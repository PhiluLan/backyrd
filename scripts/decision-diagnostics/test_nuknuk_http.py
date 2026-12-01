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


class LiveTransportBoundaries(unittest.TestCase):
    def run_server(self, fake):
        from contextlib import contextmanager
        @contextmanager
        def server_context():
            servers = []
            def factory(_address, handler):
                server = ThreadingHTTPServer(('127.0.0.1', 0), handler)
                servers.append(server)
                return server
            with patch.object(runtime, 'ThreadingHTTPServer', factory):
                worker = threading.Thread(target=runtime.serve, args=(fake, 0), daemon=True)
                worker.start()
                for _ in range(200):
                    if servers: break
                    threading.Event().wait(.005)
                server = servers[0]
                try: yield f'http://127.0.0.1:{server.server_port}'
                finally:
                    server.shutdown(); server.server_close(); worker.join(2)
        return server_context()

    def test_expired_active_work_is_degraded_and_late_result_is_not_success(self):
        started, release = threading.Event(), threading.Event()
        class Fake:
            lock = threading.Lock()
            config = {'model':'fixture','adapter':'fixture','prefixSha256':'0'*64}
            def complete(self, value, **options):
                started.set(); release.wait(4)
                return {'model':runtime.ALIAS,'choices':[]}
        with self.run_server(Fake()) as url:
            statuses = []
            def request():
                try: statuses.append(urlopen(Request(url+'/v1/chat/completions',data=b'{}',headers={'X-Nuknuk-Time-Budget-Ms':'20'}),timeout=5).status)
                except HTTPError as e: statuses.append(e.code)
            caller=threading.Thread(target=request); caller.start(); self.assertTrue(started.wait(1))
            threading.Event().wait(2.1)
            with self.assertRaises(HTTPError) as error: urlopen(url+'/health')
            self.assertEqual(error.exception.code,503)
            self.assertEqual(json.load(error.exception)['status'],'degraded')
            release.set(); caller.join(2)
            self.assertEqual(statuses,[504])
            health=json.load(urlopen(url+'/health'))
            self.assertEqual(health['status'],'ready'); self.assertFalse(health['busy'])

    def test_client_disconnect_cancels_work_and_releases_the_model_slot(self):
        import socket, time
        started, cancelled = threading.Event(), threading.Event()
        class Fake:
            lock = threading.Lock()
            config = {'model':'fixture','adapter':'fixture','prefixSha256':'0'*64}
            calls = 0
            def complete(self, value, **options):
                self.calls += 1
                if self.calls == 1:
                    started.set()
                    deadline=time.monotonic()+2
                    while time.monotonic()<deadline:
                        if options['cancelled']():
                            cancelled.set(); raise ConnectionError('fixture_disconnected')
                        threading.Event().wait(.005)
                    raise AssertionError('Disconnected work was retained')
                return {'model':runtime.ALIAS,'choices':[]}
        with self.run_server(Fake()) as url:
            port=int(url.rsplit(':',1)[1]); client=socket.create_connection(('127.0.0.1',port))
            client.sendall(b'POST /v1/chat/completions HTTP/1.1\r\nHost: localhost\r\nContent-Length: 2\r\n\r\n{}')
            self.assertTrue(started.wait(1)); client.close(); self.assertTrue(cancelled.wait(1))
            for _ in range(100):
                if not json.load(urlopen(url+'/health'))['busy']:break
                threading.Event().wait(.005)
            self.assertEqual(urlopen(Request(url+'/v1/chat/completions',data=b'{}')).status,200)


if __name__ == '__main__':
    unittest.main()
