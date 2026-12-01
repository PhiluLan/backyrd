import importlib.util
import json
from pathlib import Path
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import patch
from http.server import ThreadingHTTPServer

spec = importlib.util.spec_from_file_location('nuknuk_http', Path(__file__).with_name('nuknuk-http.py'))
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)


class HTTPContract(unittest.TestCase):
    def test_r14_identity_is_pinned_and_unreleased_r15_is_rejected(self):
        import os
        def selected(model):
            with patch.dict(os.environ, {'BACKYRD_NUKNUK_MODEL': model}):
                candidate = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(candidate)
                return candidate
        selected_r14 = selected('nuknuk-9b-r14')
        self.assertEqual(selected_r14.ADAPTER_HASH, 'b585b6cf18d6b6fdad63838ded18336d0c9dcacb52ab89e689b153c163db9edb')
        request = self.request(); request['model'] = 'nuknuk-9b-r14'
        self.assertEqual(selected_r14.validate_request(request, {'type': 'object'}), request['messages'])
        request['model'] = 'nuknuk-9b-r13'
        with self.assertRaises(ValueError): selected_r14.validate_request(request, {'type': 'object'})
        with self.assertRaisesRegex(ValueError, 'model_identity_invalid'): selected('nuknuk-9b-r15')

    def request(self):
        return {'model': runtime.ALIAS, 'stream': False, 'temperature': 0, 'max_tokens': 2048,
                'chat_template_kwargs': {'enable_thinking': False},
                'messages': [{'role': 'system', 'content': 'Static contract'}, {'role': 'user', 'content': 'Synthetic request'}],
                'response_format': {'type': 'json_schema', 'json_schema': {'name': 'nuknuk_compact_search', 'strict': True, 'schema': {'type': 'object'}}}}

    def test_only_reviewed_model_generation_and_schema_are_accepted(self):
        request = self.request()
        schema = request['response_format']['json_schema']['schema']
        self.assertEqual(runtime.validate_request(request, schema), request['messages'])
        for key, value in [('model', 'old-model'), ('stream', True), ('temperature', .5), ('max_tokens', 4000), ('messages', []), ('chat_template_kwargs', {'enable_thinking': True})]:
            changed = {**request, key: value}
            with self.assertRaises(ValueError):
                runtime.validate_request(changed, schema)
        with self.assertRaises(ValueError):
            runtime.validate_request(request, {'type': 'array'})

    def test_model_not_invoked_for_wrong_routes_or_oversized_bodies(self):
        class Fake:
            lock = threading.Lock()
            config = {'model': 'synthetic-model', 'adapter': 'synthetic-adapter', 'prefixSha256': '0'*64}
            def complete(self, value):
                raise AssertionError('Inference must not be called')
        real_server = ThreadingHTTPServer
        captured = []
        def server(address, handler):
            instance = real_server(('127.0.0.1', 0), handler)
            captured.append(instance)
            return instance
        with patch.object(runtime, 'ThreadingHTTPServer', server):
            thread = threading.Thread(target=runtime.serve, args=(Fake(), 0), daemon=True)
            thread.start()
            for _ in range(100):
                if captured:
                    break
                threading.Event().wait(.01)
            instance = captured[0]
            url = f'http://127.0.0.1:{instance.server_port}'
            try:
                self.assertEqual(json.load(urlopen(url+'/health'))['model'], runtime.ALIAS)
                for route, body, expected in [('/wrong', b'{}', 404), ('/v1/chat/completions', b'x'*65537, 413)]:
                    with self.assertRaises(HTTPError) as result:
                        urlopen(Request(url+route, data=body, method='POST'))
                    self.assertEqual(result.exception.code, expected)
            finally:
                instance.shutdown()
                instance.server_close()
                thread.join(2)


if __name__ == '__main__':
    unittest.main()
