import fitz
import os
from PIL import Image

pdf_path = r'C:\Users\prathmesh\.gemini\antigravity\brain\b3d92eb7-f32c-4a91-a841-d201397f92de\.user_uploaded\media_1796016669025_638910bb.pdf'
out_dir = r'C:\Users\prathmesh\.gemini\antigravity\brain\b3d92eb7-f32c-4a91-a841-d201397f92de'

doc = fitz.open(pdf_path)
page = doc[0]
print("Page rect:", page.rect)

imgs = page.get_images()
print("Embedded images count:", len(imgs))
for i, img in enumerate(imgs):
    xref = img[0]
    base_img = doc.extract_image(xref)
    ext = base_img["ext"]
    w = base_img["width"]
    h = base_img["height"]
    print(f"Image {i}: format={ext}, size={w}x{h}")
    out_name = os.path.join(out_dir, f"extracted_logo_{i}.{ext}")
    with open(out_name, "wb") as f:
        f.write(base_img["image"])
    print("Saved", out_name)

# Also render page at high DPI
mat = fitz.Matrix(3.0, 3.0)
pix = page.get_pixmap(matrix=mat)
rendered_path = os.path.join(out_dir, "rendered_logo_page.png")
pix.save(rendered_path)
print("Rendered page to", rendered_path, f"{pix.width}x{pix.height}")
