import os
from PIL import Image, ImageDraw, ImageFont

import utils.transport
import utils.session
FONT_DIR = r'd:\food-project\scripts\fonts'
BLACK = os.path.join(FONT_DIR, 'Poppins-Black.ttf')
EXTRA = os.path.join(FONT_DIR, 'Poppins-ExtraBold.ttf')
BOLD = os.path.join(FONT_DIR, 'Poppins-Bold.ttf')
SEMI = os.path.join(FONT_DIR, 'Poppins-SemiBold.ttf')

OUT_DIR = r'C:\Users\prathmesh\.gemini\antigravity\brain\b3d92eb7-f32c-4a91-a841-d201397f92de'
DEL_ASSETS = r'd:\food-project\mobile-delivery\assets'
DEL_DEST = r'd:\food-project\mobile-delivery\src\assets\login-defaults'
DOWNLOADS_ROOT = r'C:\Users\prathmesh\Downloads\Ariston-Food\Ariston Login Banners'
DEL_DOWN = os.path.join(DOWNLOADS_ROOT, 'Delivery login banners')

leaf_im = Image.open(os.path.join(OUT_DIR, 'extracted_leaf.png')).convert('RGBA')
smile_raw = Image.open(r'd:\food-project\mobile-user\assets\splash-smile.png')
smile_crop = smile_raw.crop(smile_raw.getbbox())

# =========================================================================
# 1. SPLASH WORDMARK: "Ariston" (900 x 421)
# =========================================================================
d_wm = Image.new('RGBA', (900, 421), (0, 0, 0, 0))
draw = ImageDraw.Draw(d_wm)
f = ImageFont.truetype(EXTRA, 110)
text = 'Ariston'
bbox = draw.textbbox((0, 0), text, font=f)
tx = (900 - (bbox[2] - bbox[0])) // 2
ty = 90
draw.text((tx, ty), text, font=f, fill=(255, 255, 255, 255))

w_arist = draw.textbbox((0, 0), 'Arist', font=f)[2]
w_aristo = draw.textbbox((0, 0), 'Aristo', font=f)[2]
o_mid_x = tx + (w_arist + w_aristo) / 2.0
leaf_w = 66
leaf_h = int(leaf_im.height * (leaf_w / leaf_im.width))
leaf_s = leaf_im.resize((leaf_w, leaf_h), Image.BICUBIC)
d_wm.paste(leaf_s, (int(o_mid_x - 36), int(ty + bbox[1] - leaf_h + 10)), leaf_s)

sw = 240
sh = int(smile_crop.height * (sw / smile_crop.width))
smile_s = smile_crop.resize((sw, sh), Image.BICUBIC)
sx = (900 - sw) // 2
sy = ty + bbox[3] + 16
d_wm.paste(smile_s, (sx, sy), smile_s)

d_wm.save(os.path.join(DEL_ASSETS, 'splash-wordmark-light.png'))
print("Saved splash-wordmark-light.png")

# =========================================================================
# 2. SPLASH ICON (1024 x 1024): Ariston + DELIVERY PARTNER
# =========================================================================
partner_lbl = Image.open(os.path.join(DEL_ASSETS, 'splash-partner-label.png')).convert('RGBA')
lbl_crop = partner_lbl.crop(partner_lbl.getbbox())

wm_c = d_wm.crop(d_wm.getbbox())
target_wm_w = 540
target_wm_h = int(wm_c.height * (target_wm_w / wm_c.width))
wm_s = wm_c.resize((target_wm_w, target_wm_h), Image.BICUBIC)

target_lbl_w = 480
target_lbl_h = int(lbl_crop.height * (target_lbl_w / lbl_crop.width))
lbl_s = lbl_crop.resize((target_lbl_w, target_lbl_h), Image.BICUBIC)

gap = 45
total_h = target_wm_h + gap + target_lbl_h
start_y = (1024 - total_h) // 2

splash_icon = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
splash_icon.paste(wm_s, ((1024 - target_wm_w) // 2, start_y), wm_s)
splash_icon.paste(lbl_s, ((1024 - target_lbl_w) // 2, start_y + target_wm_h + gap), lbl_s)

splash_icon.save(os.path.join(DEL_ASSETS, 'splash-icon-light.png'))
print("Saved splash-icon-light.png")

# =========================================================================
# 3. APP ICON & ADAPTIVE FOREGROUND (1024 x 1024)
# =========================================================================
block_c = splash_icon.crop(splash_icon.getbbox())
safe_diam = 580
scale = safe_diam / max(block_c.width, block_c.height)
bw = int(block_c.width * scale)
bh = int(block_c.height * scale)
block_s = block_c.resize((bw, bh), Image.BICUBIC)

fg = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
fg.paste(block_s, ((1024 - bw) // 2, (1024 - bh) // 2), block_s)
fg.save(os.path.join(DEL_ASSETS, 'android-icon-foreground.png'))
print("Saved android-icon-foreground.png")

# Full icon (RGB)
icon_full = Image.new('RGB', (1024, 1024), (21, 73, 139))
icon_full.paste(fg, (0, 0), fg)
icon_full.save(os.path.join(DEL_ASSETS, 'icon.png'))
print("Saved icon.png")

# Monochrome
mono = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
for y in range(1024):
    for x in range(1024):
        _, _, _, a = fg.getpixel((x, y))
        if a > 30:
            mono.putpixel((x, y), (255, 255, 255, a))
mono.save(os.path.join(DEL_ASSETS, 'android-icon-monochrome.png'))
print("Saved android-icon-monochrome.png")

# Background
bg = Image.new('RGB', (1024, 1024), (21, 73, 139))
bg.save(os.path.join(DEL_ASSETS, 'android-icon-background.png'))
print("Saved android-icon-background.png")

# =========================================================================
# 4. DELIVERY LOGIN BANNERS (NO "RIDER")
# =========================================================================
print("Updating Delivery Login Banners...")
f_d_logo = ImageFont.truetype(BOLD, 26)
f_d_head = ImageFont.truetype(BLACK, 62)

# Delivery 1: Ride with Ariston. Earn every day.
d1 = Image.open('d1_pristine.webp').convert('RGBA')
draw_d1 = ImageDraw.Draw(d1)
# Top logo badge
draw_d1.rectangle([(55, 135), (370, 215)], fill=(20, 20, 20, 255))
draw_d1.text((75, 180), 'Ariston Delivery Partner', font=f_d_logo, fill=(255, 255, 255, 255), anchor='lm')
# Headline
draw_d1.rectangle([(60, 245), (860, 350)], fill=(20, 20, 20, 255))
draw_d1.text((75, 298), 'Ride with Ariston.', font=f_d_head, fill=(255, 255, 255, 255), anchor='lm')
d1_rgb = d1.convert('RGB')
d1_rgb.save(os.path.join(DEL_DEST, 'banner-1.webp'), 'WEBP', quality=95)
d1_rgb.save(os.path.join(DEL_DOWN, '1-ride-and-earn.webp'), 'WEBP', quality=95)

# Delivery 2: Weekly payouts (bg: 157, 17, 62)
d2_src = os.path.join(DEL_DOWN, '2-weekly-payouts.webp')
d2 = Image.open(d2_src).convert('RGBA')
draw_d2 = ImageDraw.Draw(d2)
draw_d2.rectangle([(55, 125), (370, 215)], fill=(157, 17, 62, 255))
draw_d2.text((75, 180), 'Ariston Delivery Partner', font=f_d_logo, fill=(255, 255, 255, 255), anchor='lm')
d2_rgb = d2.convert('RGB')
d2_rgb.save(os.path.join(DEL_DEST, 'banner-2.webp'), 'WEBP', quality=95)
d2_rgb.save(os.path.join(DEL_DOWN, '2-weekly-payouts.webp'), 'WEBP', quality=95)

# Delivery 3: Flexible hours (bg: 255, 213, 82)
d3_src = os.path.join(DEL_DOWN, '3-flexible-hours.webp')
d3 = Image.open(d3_src).convert('RGBA')
draw_d3 = ImageDraw.Draw(d3)
draw_d3.rectangle([(55, 125), (370, 215)], fill=(255, 213, 82, 255))
draw_d3.text((75, 180), 'Ariston Delivery Partner', font=f_d_logo, fill=(25, 25, 25, 255), anchor='lm')
d3_rgb = d3.convert('RGB')
d3_rgb.save(os.path.join(DEL_DEST, 'banner-3.webp'), 'WEBP', quality=95)
d3_rgb.save(os.path.join(DEL_DOWN, '3-flexible-hours.webp'), 'WEBP', quality=95)

# Delivery 4: Safety support (bg: 227, 51, 72)
d4_src = os.path.join(DEL_DOWN, '4-safety-support.webp')
d4 = Image.open(d4_src).convert('RGBA')
draw_d4 = ImageDraw.Draw(d4)
draw_d4.rectangle([(55, 125), (370, 215)], fill=(227, 51, 72, 255))
draw_d4.text((75, 180), 'Ariston Delivery Partner', font=f_d_logo, fill=(255, 255, 255, 255), anchor='lm')
d4_rgb = d4.convert('RGB')
d4_rgb.save(os.path.join(DEL_DEST, 'banner-4.webp'), 'WEBP', quality=95)
d4_rgb.save(os.path.join(DEL_DOWN, '4-safety-support.webp'), 'WEBP', quality=95)

print("All delivery partner assets and banners updated successfully!")
