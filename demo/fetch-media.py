"""Fetch the demo's public-domain/CC0 media from Wikimedia Commons into docs/demo/media (needs ffmpeg)."""
import json, subprocess, tempfile, time, urllib.parse, urllib.request, pathlib
OUT = pathlib.Path(__file__).parent.parent / "docs/demo/media"
UA = {"User-Agent": "demo-asset-fetch/1.0"}
AUDIO = {
    "gymnopedie1": "File:Gymnopedie No. 1..ogg",
    "gymnopedie3": "File:Gymnopédie no.3.ogg",
    "bach-prelude": "File:Bach - Cello Suite no. 1 in G major, BWV 1007 - I. Prélude.ogg",
    "bach-prelude-2": "File:Bach Cello Suite 1 Prelude (BWV 1007) Played by Chris.ogg",
}
ART = {
    "sunflowers": "Vincent Willem van Gogh 127.jpg",
    "waterlilies": "Claude Monet - Water Lilies - 1906, Ryerson.jpg",
    "starry": "Van Gogh - Starry Night - Google Art Project.jpg",
    "wave": "Tsunami by hokusai 19th century.jpg",
}

def get(url):
    for i in range(4):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA)).read()
        except urllib.error.HTTPError as e:
            if e.code != 429: raise
            time.sleep(10 * (i + 1))
    raise SystemExit("rate limited: " + url)

def info(title):
    q = dict(action="query", format="json", titles=title, prop="imageinfo", iiprop="url|extmetadata", iiurlwidth=500)
    page = next(iter(json.loads(get("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(q)))["query"]["pages"].values()))
    i = page["imageinfo"][0]
    lic = i["extmetadata"]["LicenseShortName"]["value"]
    assert lic.lower().startswith(("public domain", "cc0")), (title, lic)
    return i, lic

OUT.mkdir(parents=True, exist_ok=True)
for name, title in AUDIO.items():
    i, lic = info(title)
    with tempfile.NamedTemporaryFile() as f:
        f.write(get(i["url"])); f.flush()
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", f.name, "-t", "90", "-vn", "-ac", "2", "-b:a", "96k",
                        "-af", "afade=t=out:st=86:d=4", str(OUT / (name + ".mp3"))], check=True)
    print(name, lic)
for name, title in ART.items():
    i, lic = info("File:" + title)
    (OUT / (name + ".jpg")).write_bytes(get(i["thumburl"]))
    print(name, lic)
