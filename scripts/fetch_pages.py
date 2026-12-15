"""Download every listing page in raw/urls.txt into raw/details (polite, retrying)."""
import urllib.request, pathlib, time, concurrent.futures as cf
root = pathlib.Path(__file__).resolve().parent.parent
def get(u):
    f = root/'raw/details'/(u.rstrip('/').split('/')[-1]+'.html')
    if f.exists() and f.stat().st_size > 5000: return True
    for k in range(5):
        try:
            f.write_bytes(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=40).read()); return True
        except Exception: time.sleep(2 + 3*k)
    return False
urls = [u for u in (root/'raw/urls.txt').read_text().split() if u]
with cf.ThreadPoolExecutor(4) as ex: ok = list(ex.map(get, urls))
print(sum(ok), '/', len(urls))
