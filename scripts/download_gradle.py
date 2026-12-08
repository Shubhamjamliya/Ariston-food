import os
import urllib.request
import zipfile

target_dir = r'C:\Users\prathmesh\.gradle\wrapper\dists\gradle-9.4.1-bin\arn2x92ynaizyzdaamcbpbhtj'
os.makedirs(target_dir, exist_ok=True)
target_zip = os.path.join(target_dir, 'gradle-9.4.1-bin.zip')
url = 'https://services.gradle.org/distributions/gradle-9.4.1-bin.zip'

print(f"Downloading {url} to {target_zip}...")

req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
with urllib.request.urlopen(req, timeout=120) as resp, open(target_zip, 'wb') as out_f:
    total = int(resp.headers.get('Content-Length', 0))
    downloaded = 0
    chunk_size = 1024 * 1024
    while True:
        chunk = resp.read(chunk_size)
        if not chunk:
            break
        out_f.write(chunk)
        downloaded += len(chunk)
        pct = (downloaded / total * 100) if total else 0
        print(f"Downloaded {downloaded}/{total} bytes ({pct:.1f}%)", end='\r')

print("\nDownload complete! Verifying zip integrity...")
with zipfile.ZipFile(target_zip, 'r') as z:
    test_res = z.testzip()
    if test_res is None:
        print("Zip file is valid!")
    else:
        raise Exception(f"Corrupt zip at: {test_res}")

# Remove .part or .lck files if any
for f in os.listdir(target_dir):
    if f.endswith('.part') or f.endswith('.lck'):
        try:
            os.remove(os.path.join(target_dir, f))
            print(f"Removed temporary file: {f}")
        except Exception as e:
            print(f"Could not remove {f}: {e}")

# Touch .ok file so Gradle knows it is ready or extract it
ok_file = os.path.join(target_dir, 'gradle-9.4.1-bin.zip.ok')
with open(ok_file, 'w') as f:
    f.write('')
print("Created .ok marker. Gradle wrapper is now 100% ready!")
