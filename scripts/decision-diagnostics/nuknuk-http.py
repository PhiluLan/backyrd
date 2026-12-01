"""Single-model localhost OpenAI transport with bounded, static-only RAM prefix reuse.

Run only through nuknuk-resource-guard.py. The authenticated tunnel remains the
public boundary. No request text, output, full prompt or user KV state is logged.
"""
import argparse
import copy
from contextlib import contextmanager
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import socket
import select
from pathlib import Path
import threading
import time

MODEL_IDENTITIES = {
    'nuknuk-9b-r10': '8ce019ee73a672fb138b147601fbf4cc481132963cc18527a449978e4fd9a53f',
    'nuknuk-9b-r13': '90ac651c1a59bfbca6211cb75d027c22f2f8565bc493273a6e887d708364b4cc',
    'nuknuk-9b-r14': 'b585b6cf18d6b6fdad63838ded18336d0c9dcacb52ab89e689b153c163db9edb',
}
ALIAS = os.environ.get('BACKYRD_NUKNUK_MODEL', 'nuknuk-9b-r10')
if ALIAS not in MODEL_IDENTITIES:
    raise ValueError('model_identity_invalid')
ADAPTER_HASH = MODEL_IDENTITIES[ALIAS]
BOUNDARY = 1952
ADAPTER_CONFIG_HASH = 'b31013cd9d43e92b94b6c23f8459f64cdd8de87eeeaa6eb2e813e8cd5590f68a'


def digest(ids):
    return hashlib.sha256(json.dumps(list(ids), separators=(',', ':')).encode()).hexdigest()


def normalized_schema(schema):
    normalized = copy.deepcopy(schema)
    props = normalized.get('properties', {})
    if set(props) == {'changes', 'additions', 'clarification'}:
        changes = props['changes']
        if changes.get('maxItems') not in (0, 128):
            raise ValueError('update_bound_invalid')
        changes['maxItems'] = 128
        ids = changes['items']['properties']['id'].pop('enum', [])
        if not isinstance(ids, list) or len(ids) > 384 or any(not isinstance(v, str) or not 0 < len(v) <= 128 for v in ids):
            raise ValueError('update_ids_invalid')
    return normalized


def validate_request(value, schema, additional_schemas=()):
    if not isinstance(value, dict) or value.get('model') != ALIAS or value.get('stream') is not False:
        raise ValueError('request_contract_invalid')
    if value.get('max_tokens') not in (96, 2048) or value.get('temperature') != 0:
        raise ValueError('generation_contract_invalid')
    messages = value.get('messages')
    if not isinstance(messages, list) or len(messages) != 2:
        raise ValueError('messages_invalid')
    for message, role in zip(messages, ['system', 'user']):
        if not isinstance(message, dict) or set(message) != {'role', 'content'} or message['role'] != role:
            raise ValueError('messages_invalid')
        if not isinstance(message['content'], str) or not message['content']:
            raise ValueError('messages_invalid')
    fmt = value.get('response_format', {})
    target = fmt.get('json_schema', {})
    if fmt.get('type') != 'json_schema' or target.get('strict') is not True or not any(normalized_schema(target.get('schema', {})) == normalized_schema(allowed) for allowed in [schema, *additional_schemas]):
        raise ValueError('schema_invalid')
    if target.get('name') != ('backyrd_dialogue_route' if value['max_tokens'] == 96 else 'nuknuk_compact_search') or value.get('chat_template_kwargs', {}) != {'enable_thinking': False}:
        raise ValueError('profile_invalid')
    return messages


@contextmanager
def bounded_wired(model, streams=None):
    import mlx.core as mx
    previous = mx.set_wired_limit(24 * 1024**3)
    if previous > 24 * 1024**3:
        raise ValueError('inherited_wired_limit_invalid')
    try:
        yield
    finally:
        for stream in streams or [None]:
            mx.synchronize(stream) if stream is not None else mx.synchronize()
        mx.set_wired_limit(previous)


class Runtime:
    def __init__(self, config):
        from collections import Counter
        import numpy as np
        import mlx.core as mx
        from mlx.utils import tree_flatten
        from mlx_vlm import load
        from mlx_vlm.apc import APCManager, self_check_model_apc
        from mlx_vlm.apc_coordinator import APCCoordinator
        from mlx_vlm.generate import dispatch
        self.config, self.lock = config, threading.Lock()
        for filename, expected in [('adapters.safetensors', ADAPTER_HASH), ('adapter_config.json', ADAPTER_CONFIG_HASH)]:
            if hashlib.sha256((Path(config['adapter']) / filename).read_bytes()).hexdigest() != expected:
                raise ValueError('adapter_identity_invalid')
        self.model, self.processor = load(config['model'], adapter_path=config['adapter'])
        loaded = {k: v for k, v in tree_flatten(self.model.parameters()) if k.endswith(('.lora_a', '.lora_b'))}
        stored = mx.load(str(Path(config['adapter']) / 'adapters.safetensors'))
        if len(loaded) != 64 or set(loaded) != set(stored) or any(
            hashlib.sha256(np.asarray(loaded[k]).tobytes()).digest() != hashlib.sha256(np.asarray(stored[k]).tobytes()).digest() for k in loaded):
            raise ValueError('effective_adapter_factors_invalid')
        modules = [v for _, v in self.model.named_modules() if hasattr(v, 'lora_a') and hasattr(v, 'lora_b')]
        if len(modules) != 32 or any(int(v.lora_a.shape[-1]) != 16 or float(v.scale) != 2.0 or float(1-v.dropout._p_1) != 0 for v in modules):
            raise ValueError('effective_adapter_scale_invalid')
        self.model.eval()
        self.tokenizer = getattr(self.processor, 'tokenizer', self.processor)
        check = self_check_model_apc(self.model, log=False)
        if not check.ok or check.layer_count != 32 or Counter(check.layer_types) != {'ArraysCache': 24, 'KVCache': 8}:
            raise ValueError('hybrid_cache_selfcheck_failed')
        dispatch.wired_limit = bounded_wired
        self.manager = APCManager(num_blocks=256, block_size=16, disk=None, overrides={
            'checkpoint_entries': 2, 'checkpoint_interval_tokens': 0,
            'checkpoint_guard_tokens': 1, 'memory_max_gb': 1, 'memory_reserve_gb': 1})
        if self.manager.disk is not None or self.manager.memory_max_bytes != 1024**3:
            raise ValueError('cache_configuration_invalid')
        self.coordinator = APCCoordinator(self.manager, self.model.language_model)
        self.complete(config['warmup'])

    def complete(self, value, *, cancelled=None, budget_seconds=27):
        from mlx_vlm.generate import stream_generate
        from mlx_vlm.structured import build_json_schema_logits_processor
        started = time.monotonic()
        def check_budget():
            if cancelled is not None and cancelled():
                raise ConnectionError('request_cancelled')
            if time.monotonic() - started > budget_seconds:
                raise TimeoutError('response_deadline_exceeded')
        check_budget()
        messages = validate_request(value, self.config['schema'], self.config.get('additionalSchemas', []))
        routing = value['max_tokens'] == 96
        prompt = self.tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True, enable_thinking=False)
        ids = self.tokenizer.encode(prompt, add_special_tokens=False)
        if not 0 < len(ids) <= 4800 or not routing and (len(ids) <= BOUNDARY or digest(ids[:BOUNDARY]) != self.config['prefixSha256']):
            raise ValueError('static_prefix_or_context_invalid')
        # Preserve only the validated system prefix, never the reference or user tail.
        self.manager.exact_cache_guard_tokens = max(1, len(ids) - BOUNDARY)
        if not routing and (not self.coordinator.enabled or self.coordinator.strategy != 'checkpoint' or self.coordinator.checkpoint_lengths(ids, set()) != [BOUNDARY]):
            raise ValueError('checkpoint_policy_invalid')
        grammar = build_json_schema_logits_processor(self.tokenizer, value['response_format']['json_schema']['schema'])
        check_budget()
        generation = stream_generate(self.model, self.processor, prompt, max_tokens=min(value['max_tokens'], 5120-len(ids)),
            temperature=0, top_p=1, top_k=0, prefill_step_size=4096, logits_processors=[grammar],
            apc_manager=None if routing else self.manager, apc_tenant='backyrd-r10-static-prefix')
        text, final = '', None
        try:
            for part in generation:
                check_budget()
                text += part.text
                if part.finish_reason is not None:
                    final = part
        except Exception:
            self.manager.clear()
            raise
        finally:
            generation.close()
        for entry in self.manager._exact_cache.values():
            if len(entry.token_ids) != BOUNDARY or digest(entry.token_ids) != self.config['prefixSha256']:
                self.manager.clear()
                raise ValueError('private_tail_cache_rejected')
        if final is None or final.finish_reason != 'stop':
            raise ValueError('generation_incomplete')
        json.loads(text)
        return {'model': ALIAS, 'choices': [{'index': 0, 'finish_reason': 'stop', 'message': {'role': 'assistant', 'content': text}}]}


def serve(runtime, port):
    stats = {'active_since': None, 'deadline': None, 'last_success': time.monotonic(),
             'completed': 0, 'failed': 0}
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def send(self, status, value):
            body = json.dumps(value).encode()
            self.send_response(status)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def do_GET(self):
            if self.path != '/health':
                return self.send(404, {})
            now = time.monotonic()
            expired = stats['deadline'] is not None and now > stats['deadline'] + 2
            self.send(503 if expired else 200, {'status': 'degraded' if expired else 'ready',
                'busy': stats['active_since'] is not None,
                'inflightMs': round((now - stats['active_since']) * 1000) if stats['active_since'] is not None else None,
                'lastSuccessAgeMs': round((now - stats['last_success']) * 1000),
                'completedRequests': stats['completed'], 'failedRequests': stats['failed'],
                'model': ALIAS, 'loaded_model': runtime.config['model'],
                'loaded_adapter': runtime.config['adapter'], 'adapterSha256': ADAPTER_HASH,
                'prefixSha256': runtime.config['prefixSha256'], 'staticPrefixTokens': BOUNDARY})

        def do_POST(self):
            if self.path != '/v1/chat/completions':
                return self.send(404, {})
            if not runtime.lock.acquire(blocking=False):
                return self.send(503, {'error': 'model_busy'})
            try:
                self.connection.settimeout(5)
                size = int(self.headers.get('Content-Length', '0'))
                if self.headers.get('Transfer-Encoding') or not 0 < size <= 65536:
                    return self.send(413, {'error': 'body_size_invalid'})
                value = json.loads(self.rfile.read(size))
                budget_ms = int(self.headers.get('X-Nuknuk-Time-Budget-Ms', '27000'))
                if not 1 <= budget_ms <= 27000:
                    raise ValueError('request_budget_invalid')
                def cancelled():
                    try:
                        readable, _, _ = select.select([self.connection], [], [], 0)
                        return bool(readable) and self.connection.recv(1, socket.MSG_PEEK) == b''
                    except OSError:
                        return True
                stats['active_since'] = time.monotonic()
                stats['deadline'] = stats['active_since'] + budget_ms / 1000
                result = runtime.complete(value, cancelled=cancelled, budget_seconds=budget_ms / 1000)
                if time.monotonic() > stats['deadline']:
                    raise TimeoutError('response_deadline_exceeded')
                result['timing'] = {'inference_ms': round((time.monotonic() - stats['active_since']) * 1000)}
                stats['last_success'] = time.monotonic()
                stats['completed'] += 1
                self.send(200, result)
            except (ValueError, TypeError, KeyError):
                self.send(422, {'error': 'request_or_output_invalid'})
            except TimeoutError:
                stats['failed'] += 1
                self.send(504, {'error': 'model_timeout'})
            except Exception:
                stats['failed'] += 1
                self.send(503, {'error': 'model_unavailable'})
            finally:
                stats['active_since'] = None
                stats['deadline'] = None
                runtime.lock.release()
    ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', type=Path, required=True)
    parser.add_argument('--port', type=int, default=8088)
    args = parser.parse_args()
    if os.environ.get('HF_HUB_OFFLINE') != '1' or os.environ.get('TRANSFORMERS_OFFLINE') != '1':
        raise ValueError('offline_runtime_required')
    serve(Runtime(json.loads(args.config.read_text())), args.port)
