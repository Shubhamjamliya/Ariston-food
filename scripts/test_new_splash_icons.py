import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONT_DIR = r'd:\food-project\scripts\fonts'
BLACK = os.path.join(FONT_DIR, 'Poppins-Black.ttf')
EXTRA = os.path.join(FONT_DIR, 'Poppins-ExtraBold.ttf')
BOLD = os.path.join(FONT_DIR, 'Poppins-Bold.ttf')
SEMI = os.path.join(FONT_DIR, 'Poppins-SemiBold.ttf')

OUT_DIR = r'C:\Users\prathmesh\.gemini\antigravity\brain\b3d92eb7-f32c-4a91-a841-d201397f92de'

# Load leaf and smile
leaf_im = Image.open(os.path.join(OUT_DIR, 'extracted_leaf.png')).convert('RGBA')
smile_im = Image.open(os.path.join(OUT_DIR, 'pure_smile_curve.png')).convert('RGBA')

# =========================================================================
# 1. USER SPLASH WORDMARK: "Ariston Oasis" (900 x 421)
# =========================================================================
def create_user_splash_wordmark():
    im = Image.new('RGBA', (900, 421), (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)
    f_text = ImageFont.truetype(EXTRA, 92)
    
    text = "Ariston Oasis"
    bbox = draw.textbbox((0, 0), text, font=f_text)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = (900 - tw) // 2
    ty = 100
    
    # Draw text
    draw.text((tx, ty), text, font=f_text, fill=(255, 255, 255, 255))
    
    # Find position of 'o' in "Ariston":
    # 'Arist' width:
    w_arist = draw.textbbox((0, 0), "Arist", font=f_text)[2]
    w_aristo = draw.textbbox((0, 0), "Aristo", font=f_text)[2]
    o_mid_x = tx + (w_arist + w_aristo) / 2.0
    
    # Place leaf right at top-left of 'o' (like official Ariston icon)
    leaf_w = 68
    leaf_h = int(leaf_im.height * (leaf_w / leaf_im.width))
    leaf_s = leaf_im.resize((leaf_w, leaf_h), Image.BICUBIC)
    im.paste(leaf_s, (int(o_mid_x - 38), ty - 18), leaf_s)
    
    # Place smooth smile curve below text
    sw = 380
    sh = int(smile_im.height * (sw / smile_im.width))
    smile_s = smile_im.resize((sw, sh), Image.BICUBIC)
    sx = (900 - sw) // 2
    sy = ty + th + 35
    im.paste(smile_s, (sx, sy), smile_s)
    
    return im

# =========================================================================
# 2. DELIVERY SPLASH WORDMARK: "Ariston Rider" (900 x 421)
# =========================================================================
def create_delivery_splash_wordmark():
    im = Image.new('RGBA', (900, 421), (0, 0, 0, 0))
    draw = ImageDraw.Draw(im)
    f_text = ImageFont.truetype(EXTRA, 96)
    
    text = "Ariston Rider"
    bbox = draw.textbbox((0, 0), text, font=f_text)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = (900 - tw) // 2
    ty = 100
    
    draw.text((tx, ty), text, font=f_text, fill=(255, 255, 255, 255))
    
    w_arist = draw.textbbox((0, 0), "Arist", font=f_text)[2]
    w_aristo = draw.textbbox((0, 0), "Aristo", font=f_text)[2]
    o_mid_x = tx + (w_arist + w_aristo) / 2.0
    
    leaf_w = 68
    leaf_h = int(leaf_im.height * (leaf_w / leaf_im.width))
    leaf_s = leaf_im.resize((leaf_w, leaf_h), Image.BICUBIC)
    im.paste(leaf_s, (int(o_mid_x - 38), ty - 18), leaf_s)
    
    sw = 380
    sh = int(smile_im.height * (sw / smile_im.width))
    smile_s = smile_im.resize((sw, sh), Image.BICUBIC)
    sx = (900 - sw) // 2
    sy = ty + th + 35
    im.paste(smile_s, (sx, sy), smile_s)
    
    return im

# Generate both wordmarks
u_wm = create_user_splash_wordmark()
d_wm = create_delivery_splash_wordmark()

# =========================================================================
# 3. SPLASH ICONS (1024 x 1024)
# =========================================================================
# User: Wordmark centered on 1024x1024 canvas (width ~720px)
u_wm_crop = u_wm.crop(u_wm.getbbox())
u_target_w = 720
u_target_h = int(u_wm_crop.height * (u_target_w / u_wm_crop.width))
u_wm_scaled = u_wm_crop.resize((u_target_w, u_target_h), Image.BICUBIC)

u_splash_icon = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
u_splash_icon.paste(u_wm_scaled, ((1024 - u_target_w) // 2, (1024 - u_target_h) // 2), u_wm_scaled)

# Delivery: Wordmark + Partner Label
d_wm_crop = d_wm.crop(d_wm.getbbox())
d_target_w = 620
d_target_h = int(d_wm_crop.height * (d_target_w / d_wm_crop.width))
d_wm_scaled = d_wm_crop.resize((d_target_w, d_target_h), Image.BICUBIC)

orig_lbl = Image.open(r'd:\food-project\mobile-delivery\assets\splash-partner-label.png').convert('RGBA')
lbl_crop = orig_lbl.crop(orig_lbl.getbbox())
lbl_w = 440
lbl_h = int(lbl_crop.height * (lbl_w / lbl_crop.width))
lbl_scaled = lbl_crop.resize((lbl_w, lbl_h), Image.BICUBIC)

d_splash_icon = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
gap = 25
total_h = d_target_h + gap + lbl_h
start_y = (1024 - total_h) // 2
d_splash_icon.paste(d_wm_scaled, ((1024 - d_target_w) // 2, start_y), d_wm_scaled)
d_splash_icon.paste(lbl_scaled, ((1024 - lbl_w) // 2, start_y + d_target_h + gap), lbl_scaled)

# =========================================================================
# 4. ADAPTIVE ICONS (1024 x 1024 transparent foreground)
# =========================================================================
# USER FOREGROUND:
# Extract white graphics and leaf from mobile-user/assets/icon.png
u_icon_src = Image.open(r'd:\food-project\mobile-user\assets\icon.png').convert('RGBA')
u_fg_canvas = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
for y in range(1024):
    for x in range(1024):
        r, g, b, a = u_icon_src.getpixel((x, y))
        # Exclude red background:
        # Background is #C41535 (r: 140..220, g: 0..40, b: 20..60)
        if r > 120 and g < 60 and b < 80:
            continue
        # Green leaf: g > r + 20 and g > b + 20
        if g > r + 20 and g > b + 20:
            u_fg_canvas.putpixel((x, y), (r, g, b, 255))
        # White / light text & bowl:
        elif r > 160 and g > 160 and b > 160:
            u_fg_canvas.putpixel((x, y), (r, g, b, 255))

u_fg_crop = u_fg_canvas.crop(u_fg_canvas.getbbox())
safe_diam = 580
u_fg_scale = safe_diam / max(u_fg_crop.width, u_fg_crop.height)
u_fg_w = int(u_fg_crop.width * u_fg_scale)
u_fg_h = int(u_fg_crop.height * u_fg_scale)
u_fg_res = u_fg_crop.resize((u_fg_w, u_fg_h), Image.BICUBIC)

u_adaptive_fg = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
u_adaptive_fg.paste(u_fg_res, ((1024 - u_fg_w) // 2, (1024 - u_fg_h) // 2), u_fg_res)

# DELIVERY FOREGROUND:
# Extract white graphics from mobile-delivery/assets/icon.png
d_icon_src = Image.open(r'd:\food-project\mobile-delivery\assets\icon.png').convert('RGBA')
d_fg_canvas = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
for y in range(1024):
    for x in range(1024):
        r, g, b, a = d_icon_src.getpixel((x, y))
        # Exclude blue background:
        if b > 100 and r < 60 and g < 110:
            continue
        # White scooter and text:
        if r > 160 and g > 160 and b > 160:
            d_fg_canvas.putpixel((x, y), (r, g, b, 255))

d_fg_crop = d_fg_canvas.crop(d_fg_canvas.getbbox())
d_fg_scale = safe_diam / max(d_fg_crop.width, d_fg_crop.height)
d_fg_w = int(d_fg_crop.width * d_fg_scale)
d_fg_h = int(d_fg_crop.height * d_fg_scale)
d_fg_res = d_fg_crop.resize((d_fg_w, d_fg_h), Image.BICUBIC)

d_adaptive_fg = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
d_adaptive_fg.paste(d_fg_res, ((1024 - d_fg_w) // 2, (1024 - d_fg_h) // 2), d_fg_res)

# =========================================================================
# 5. SAVE PREVIEWS FOR VISUAL INSPECTION
# =========================================================================
# Preview 1: User Wordmark on red
p1 = Image.new('RGB', (900, 421), (184, 11, 61))
p1.paste(u_wm, (0, 0), u_wm)
p1.save(os.path.join(OUT_DIR, 'v2_user_wordmark.png'))

# Preview 2: User Splash on red
p2 = Image.new('RGB', (1024, 1024), (184, 11, 61))
p2.paste(u_splash_icon, (0, 0), u_splash_icon)
p2.save(os.path.join(OUT_DIR, 'v2_user_splash.png'))

# Preview 3: Delivery Wordmark on blue
p3 = Image.new('RGB', (900, 421), (21, 73, 139))
p3.paste(d_wm, (0, 0), d_wm)
p3.save(os.path.join(OUT_DIR, 'v2_del_wordmark.png'))

# Preview 4: Delivery Splash on blue
p4 = Image.new('RGB', (1024, 1024), (21, 73, 139))
p4.paste(d_splash_icon, (0, 0), d_splash_icon)
p4.save(os.path.join(OUT_DIR, 'v2_del_splash.png'))

# Preview 5: User Adaptive Icon in circle
mask = Image.new('L', (1024, 1024), 0)
d_mask = ImageDraw.Draw(mask)
d_mask.ellipse([(172, 172), (852, 852)], fill=255)

u_icon_full = Image.new('RGB', (1024, 1024), (184, 11, 61))
u_icon_full.paste(u_adaptive_fg, (0, 0), u_adaptive_fg)
u_circle = Image.new('RGB', (1024, 1024), (30, 30, 30))
u_circle.paste(u_icon_full, (0, 0), mask)
u_circle.save(os.path.join(OUT_DIR, 'v2_user_icon_circle.png'))

# Preview 6: Delivery Adaptive Icon in circle
d_icon_full = Image.new('RGB', (1024, 1024), (21, 73, 139))
d_icon_full.paste(d_adaptive_fg, (0, 0), d_adaptive_fg)
d_circle = Image.new('RGB', (1024, 1024), (30, 30, 30))
d_circle.paste(d_icon_full, (0, 0), mask)
d_circle.save(os.path.join(OUT_DIR, 'v2_del_icon_circle.png'))

print("All V2 assets generated successfully!")
