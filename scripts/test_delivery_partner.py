import os
from PIL import Image, ImageDraw, ImageFont

FONT_DIR = r'd:\food-project\scripts\fonts'
BLACK = os.path.join(FONT_DIR, 'Poppins-Black.ttf')
EXTRA = os.path.join(FONT_DIR, 'Poppins-ExtraBold.ttf')
BOLD = os.path.join(FONT_DIR, 'Poppins-Bold.ttf')
SEMI = os.path.join(FONT_DIR, 'Poppins-SemiBold.ttf')

OUT_DIR = r'C:\Users\prathmesh\.gemini\antigravity\brain\b3d92eb7-f32c-4a91-a841-d201397f92de'

leaf_im = Image.open(os.path.join(OUT_DIR, 'extracted_leaf.png')).convert('RGBA')
smile_im = Image.open(os.path.join(OUT_DIR, 'pure_smile_curve.png')).convert('RGBA')

# -------------------------------------------------------------
# 1. PURE ARISTON WORDMARK FOR DELIVERY (900 x 421)
# -------------------------------------------------------------
# AnimatedSplash expects wordmark in top ~350px, bottom ~70px transparent
def make_ariston_wordmark(size=(900, 421), font_size=115, ty=85):
    im = Image.new('RGBA', size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)
    f = ImageFont.truetype(EXTRA, font_size)
    text = "Ariston"
    bbox = draw.textbbox((0, 0), text, font=f)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = (size[0] - tw) // 2
    draw.text((tx, ty), text, font=f, fill=(255, 255, 255, 255))
    
    # Leaf over 'o'
    w_arist = draw.textbbox((0, 0), "Arist", font=f)[2]
    w_aristo = draw.textbbox((0, 0), "Aristo", font=f)[2]
    o_mid_x = tx + (w_arist + w_aristo) / 2.0
    leaf_w = int(font_size * 0.65)
    leaf_h = int(leaf_im.height * (leaf_w / leaf_im.width))
    leaf_s = leaf_im.resize((leaf_w, leaf_h), Image.BICUBIC)
    im.paste(leaf_s, (int(o_mid_x - leaf_w * 0.52), int(ty - font_size * 0.18)), leaf_s)
    
    # Smile curve below
    sw = int(tw * 0.85)
    sh = int(smile_im.height * (sw / smile_im.width))
    smile_s = smile_im.resize((sw, sh), Image.BICUBIC)
    sx = (size[0] - sw) // 2
    sy = ty + th + 30
    im.paste(smile_s, (sx, sy), smile_s)
    
    return im

wm = make_ariston_wordmark()
wm.save(os.path.join(OUT_DIR, 'test_del_wm.png'))

# -------------------------------------------------------------
# 2. SPLASH ICON (1024 x 1024) - Wordmark + DELIVERY PARTNER
# -------------------------------------------------------------
# Load DELIVERY PARTNER label
partner_lbl = Image.open(r'd:\food-project\mobile-delivery\assets\splash-partner-label.png').convert('RGBA')
lbl_crop = partner_lbl.crop(partner_lbl.getbbox())

wm_crop = wm.crop(wm.getbbox())

# In original splash-icon: wordmark width ~ 550, label width ~ 480
target_wm_w = 540
target_wm_h = int(wm_crop.height * (target_wm_w / wm_crop.width))
wm_scaled = wm_crop.resize((target_wm_w, target_wm_h), Image.BICUBIC)

target_lbl_w = 480
target_lbl_h = int(lbl_crop.height * (target_lbl_w / lbl_crop.width))
lbl_scaled = lbl_crop.resize((target_lbl_w, target_lbl_h), Image.BICUBIC)

gap = 35
total_h = target_wm_h + gap + target_lbl_h
start_y = (1024 - total_h) // 2

splash_icon = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
splash_icon.paste(wm_scaled, ((1024 - target_wm_w) // 2, start_y), wm_scaled)
splash_icon.paste(lbl_scaled, ((1024 - target_lbl_w) // 2, start_y + target_wm_h + gap), lbl_scaled)
splash_icon.save(os.path.join(OUT_DIR, 'test_del_splash_icon.png'))

# -------------------------------------------------------------
# 3. APP ICON & ADAPTIVE FOREGROUND (1024 x 1024)
# -------------------------------------------------------------
# Full block (wordmark + label) centered in safe circle (diam 580)
block_crop = splash_icon.crop(splash_icon.getbbox())
safe_diam = 580
scale = safe_diam / max(block_crop.width, block_crop.height)
bw = int(block_crop.width * scale)
bh = int(block_crop.height * scale)
block_scaled = block_crop.resize((bw, bh), Image.BICUBIC)

fg = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
fg.paste(block_scaled, ((1024 - bw) // 2, (1024 - bh) // 2), block_scaled)
fg.save(os.path.join(OUT_DIR, 'test_del_fg.png'))

# Full icon on blue
icon_full = Image.new('RGB', (1024, 1024), (21, 73, 139))
icon_full.paste(fg, (0, 0), fg)
icon_full.save(os.path.join(OUT_DIR, 'test_del_icon.png'))

# Circle preview
mask = Image.new('L', (1024, 1024), 0)
d_mask = ImageDraw.Draw(mask)
d_mask.ellipse([(172, 172), (852, 852)], fill=255)
circle_preview = Image.new('RGB', (1024, 1024), (30, 30, 30))
circle_preview.paste(icon_full, (0, 0), mask)
circle_preview.save(os.path.join(OUT_DIR, 'test_del_circle_preview.png'))

# Splash on blue preview
splash_preview = Image.new('RGB', (1024, 1024), (21, 73, 139))
splash_preview.paste(splash_icon, (0, 0), splash_icon)
splash_preview.save(os.path.join(OUT_DIR, 'test_del_splash_preview.png'))

print("Generated test assets successfully!")
