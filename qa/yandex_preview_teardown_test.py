"""Deterministic fixture lifecycle regressions, with a real loopback server and fake driver."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from urllib.request import build_opener, ProxyHandler
import yandex_preview_smoke as fixture


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200);self.end_headers();self.wfile.write(b'alive')
    def log_message(self,*args):pass


class TeardownTest(unittest.TestCase):
    def exercise(self, inject):
        events=[]; known=[]
        fault=RuntimeError(inject)
        class Server(ThreadingHTTPServer):
            def __init__(self,*args,**kwargs):
                super().__init__(*args,**kwargs);known.append(self)
            def serve_forever(self,poll_interval=0.5):
                self.thread=threading.current_thread()
                return super().serve_forever(poll_interval)
            def shutdown(self):
                events.append('server-shutdown')
                super().shutdown()
            def server_close(self):
                events.append('server-close')
                super().server_close()
        class Browser:
            def new_context(self,**options):
                events.append('context-create')
                self.assert_options(options)
                if inject=='context-start':raise fault
                def close():
                    events.append('context-close')
                    if inject=='context-close':raise fault
                    if inject=='double':raise OSError('secondary cleanup fault')
                return SimpleNamespace(close=close)
            def assert_options(self,options):
                assert options['service_workers']=='block'
            def close(self):events.append('browser-close')
        def launch(**options):
            events.append('browser-launch')
            self.assertEqual(options,{'channel':'test-engine'})
            if inject=='browser-start':raise fault
            return Browser()
        @contextmanager
        def playwright():
            try: yield SimpleNamespace(chromium=SimpleNamespace(launch=launch))
            finally: events.append('playwright-close')
        with patch.object(fixture,'ThreadingHTTPServer',Server), patch.object(fixture,'sync_playwright',playwright):
            with self.assertRaises(RuntimeError) as raised:
                with fixture.sandbox_resources(Handler,'test-engine') as (base,_,ctx):
                    # Before injection all resources really are live; do not rely on watchdogs or interpreter shutdown.
                    with build_opener(ProxyHandler({})).open(base,timeout=2) as page: self.assertEqual(page.read(),b'alive')
                    self.assertTrue(known[0].thread.is_alive())
                    if inject!='context-close':raise fault
            self.assertIs(raised.exception,fault)
        self.assertEqual(len(known),1)
        self.assertFalse(known[0].thread.is_alive())
        self.assertEqual(known[0].socket.fileno(),-1)
        return events

    def test_assertion_failure_closes_all_resources_in_order(self):
        self.assertEqual(self.exercise('synthetic-assertion'),
                         ['browser-launch','context-create','context-close','browser-close','playwright-close','server-shutdown','server-close'])

    def test_context_close_failure_still_closes_browser_driver_and_server(self):
        self.assertEqual(self.exercise('context-close'),
                         ['browser-launch','context-create','context-close','browser-close','playwright-close','server-shutdown','server-close'])

    def test_context_start_failure_still_closes_browser_driver_and_server(self):
        self.assertEqual(self.exercise('context-start'),
                         ['browser-launch','context-create','browser-close','playwright-close','server-shutdown','server-close'])

    def test_primary_failure_is_not_masked_by_cleanup_failure(self):
        self.assertEqual(self.exercise('double'),self.exercise('synthetic-assertion'))

    def test_browser_start_failure_still_closes_driver_and_server(self):
        self.assertEqual(self.exercise('browser-start'),
                         ['browser-launch','playwright-close','server-shutdown','server-close'])

if __name__=='__main__':unittest.main()
