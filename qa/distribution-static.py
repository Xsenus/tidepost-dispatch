"""Check one built distribution at / and a strict non-root mount (stdlib only)."""
import argparse
from functools import partial
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
from threading import Thread
from urllib.error import HTTPError
from urllib.parse import quote, unquote, urljoin, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request


class AssetLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'script' and attrs.get('src'):
            self.urls.append((attrs['src'], 'script'))
        if tag == 'link' and attrs.get('href'):
            kinds = ('stylesheet', 'icon', 'manifest', 'modulepreload', 'preload')
            rel = attrs.get('rel', '').lower().split()
            self.urls.extend((attrs['href'], kind) for kind in kinds if kind in rel)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None


def require_head(opener, url, content_type, size):
    with opener(Request(url, method='HEAD'), timeout=5) as response:
        if (response.status != 200 or
                response.headers.get_content_type() != content_type or
                response.headers.get('Content-Length') != str(size) or response.read()):
            raise AssertionError(f'{url}: HEAD must match GET headers without a body')


def require_status(opener, url, method, expected, location=None):
    try:
        with opener(Request(url, method=method), timeout=5) as response:
            raise AssertionError(f'{method} {url}: expected {expected}, got {response.status}')
    except HTTPError as error:
        with error:
            if error.code != expected or error.headers.get('Location') != location:
                raise AssertionError(f'{method} {url}: unexpected {error.code} or redirect') from error
            if method == 'HEAD' and error.read():
                raise AssertionError(f'{method} {url}: unexpected response body')


def check(dist, mount):
    class StrictMount(SimpleHTTPRequestHandler):
        def send_head(self):
            # SimpleHTTPRequestHandler uses this path for both GET and HEAD.
            try:
                request = urlsplit(self.path)
            except ValueError:
                return self.send_error(404)
            if request.scheme or request.netloc:
                return self.send_error(404)
            path = unquote(request.path)
            if mount != '/' and path == mount[:-1]:
                self.send_response(308)
                # mount comes from the validated CLI argument, never the request.
                self.send_header('Location', mount)
                self.send_header('Content-Length', '0')
                self.end_headers()
                return None
            if not path.startswith(mount):
                return self.send_error(404)
            relative = path[len(mount):] or 'index.html'
            try:
                file = (dist / relative).resolve()
            except (OSError, ValueError):
                return self.send_error(404)
            if not file.is_relative_to(dist) or not file.is_file():
                return self.send_error(404)
            self.path = '/' + quote(file.relative_to(dist).as_posix(), safe='/')
            return super().send_head()

        def log_message(self, *_):
            pass

    pinned = partial(StrictMount, directory=str(dist))
    with ThreadingHTTPServer(('127.0.0.1', 0), pinned) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            origin = f'http://127.0.0.1:{server.server_port}'
            entry = origin + mount
            opener = build_opener(ProxyHandler({}), NoRedirect()).open
            with opener(entry, timeout=5) as response:
                if response.headers.get_content_type() != 'text/html':
                    raise AssertionError(f'{entry}: expected HTML')
                html = response.read()
            require_head(opener, entry, 'text/html', len(html))
            parser = AssetLinks()
            parser.feed(html.decode('utf-8'))
            if not {'script', 'stylesheet'} <= {kind for _, kind in parser.urls}:
                raise AssertionError('Expected a built script and stylesheet in index.html')
            visited = set()

            def fetch(raw, referring_url, kind=None):
                if raw.startswith(('data:', '#')):
                    return
                url = urljoin(referring_url, raw)
                ref, host = urlsplit(url), urlsplit(origin)
                if (ref.scheme, ref.netloc) != (host.scheme, host.netloc):
                    raise AssertionError(f'{mount}: unexpected external asset {raw}')
                if url in visited:
                    return
                visited.add(url)
                with opener(url, timeout=5) as response:
                    payload = response.read()
                    if not ref.path.startswith(mount):
                        raise AssertionError(f'{mount}: asset escaped mount: {url}')
                    content_type = response.headers.get_content_type()
                    if kind in ('script', 'modulepreload') and content_type not in (
                        'application/javascript', 'text/javascript', 'application/ecmascript', 'text/ecmascript'
                    ):
                        raise AssertionError(f'{url}: unexpected script MIME type: {content_type}')
                    if kind == 'stylesheet' and content_type != 'text/css':
                        raise AssertionError(f'{url}: unexpected stylesheet MIME type: {content_type}')
                    if content_type == 'text/html':
                        raise AssertionError(f'{url}: HTML fallback instead of an asset')
                    if content_type == 'text/css':
                        for match in re.finditer(r"url\(\s*(['\"]?)([^)'\"]+)\1\s*\)",
                                                 payload.decode('utf-8'), re.I):
                            fetch(match.group(2).strip(), url)
                require_head(opener, url, content_type, len(payload))

            for resource, kind in parser.urls:
                fetch(resource, entry, kind)

            negatives = {origin + mount + 'absent-distribution-probe.js'}
            redirects = 0
            if mount != '/':
                # Root, a sibling path, and copies of game assets outside the mount
                # must return 404 on both methods even from the project directory.
                negatives.update({origin + '/', origin + '/index.html', origin + '/games/other/'})
                negatives.update(origin + urlsplit(url).path[len(mount)-1:] for url in visited)
                for method in ('GET', 'HEAD'):
                    require_status(opener, origin + mount[:-1], method, 308, mount)
                    redirects += 1
            for url in sorted(negatives):
                for method in ('GET', 'HEAD'):
                    require_status(opener, url, method, 404)
            print(f'PASS {mount}: {len(visited)} local assets (GET and HEAD); '
                  f'{2 * len(negatives)} strict 404 checks; {redirects} canonical 308 checks')
        finally:
            server.shutdown()
            worker.join(timeout=5)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dist', type=Path)
    parser.add_argument('mount', help='Example: /games/example/')
    args = parser.parse_args()
    dist = args.dist.resolve(strict=True)
    if not re.fullmatch(r'/[a-z0-9-]+(?:/[a-z0-9-]+)*/', args.mount):
        parser.error('mount must be a non-root path ending with /')
    for prefix in ('/', args.mount):
        check(dist, prefix)
