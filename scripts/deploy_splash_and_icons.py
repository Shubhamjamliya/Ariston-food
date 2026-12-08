import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONT_DIR = r'd:\food-project\scripts\fonts'
EXTRA = os.path.join(FONT_DIR, 'Poppins-ExtraBold.ttf')
OUT_DIR = r'C:\Users\prathmesh\.gemini\antigravity\brain\b3d92eb7-f32c-4a91-a841-d201397f92de'

# Load leaf and smile
leaf_im = Image.open(os.path.join(OUT_DIR, 'extracted_leaf.png')).convert('RGBA')
smile_im = Image.open(os.path.join(OUT_DIR, 'pure_smile_curve.png')).convert('RGBA')

# ---------------------------------------------------------
# 1. USER SPLASH WORDMARK (900 x 421)
# ---------------------------------------------------------
u_wm = Image.new('RGBA', (900, 421), (0, 0, 0, 0))
u_draw = ImageDraw.Draw(u_wm)
f_u = ImageFont.truetype(EXTRA, 92)
text_u = "Ariston Oasis"
bbox_u = u_draw.textbbox((0, 0), text_u, font=f_u)
tw_u = bbox_u[2] - bbox_u[0]
th_u = bbox_u[3] - bbox_u[1]
tx_u = (900 - tw_u) // 2
ty_u = 100
u_draw.text((tx_u, ty_u), text_u, font=f_u, fill=(255, 255, 255, 255))

w_arist_u = u_draw.textbbox((0, 0), "Arist", font=f_u)[2]
w_aristo_u = u_draw.textbbox((0, 0), "Aristo", font=f_u)[2]
o_mid_x_u = tx_u + (w_arist_u + w_aristo_u) / 2.0

leaf_w = 68
leaf_h = int(leaf_im.height * (leaf_w / leaf_im.width))
leaf_s = leaf_im.resize((leaf_w, leaf_h), Image.BICUBIC)
u_wm.paste(leaf_s, (int(o_mid_x_u - 38), ty_u - 18), leaf_s)

sw = 380
sh = int(smile_im.height * (sw / smile_im.width))
smile_s = smile_im.resize((sw, sh), Image.BICUBIC)
u_wm.paste(smile_s, ((900 - sw) // 2, ty_u + th_u + 35), smile_s)

# ---------------------------------------------------------
# 2. DELIVERY SPLASH WORDMARK (900 x 421)
# ---------------------------------------------------------
d_wm = Image.new('RGBA', (900, 421), (0, 0, 0, 0))
d_draw = ImageDraw.Draw(d_wm)
f_d = ImageFont.truetype(EXTRA, 96)
text_d = "Ariston Rider"
bbox_d = d_draw.textbbox((0, 0), text_d, font=f_d)
tw_d = bbox_d[2] - bbox_d[0]
th_d = bbox_d[3] - bbox_d[1]
tx_d = (900 - tw_d) // 2
ty_d = 100
d_draw.text((tx_d, ty_d), text_d, font=f_d, fill=(255, 255, 255, 255))

w_arist_d = d_draw.textbbox((0, 0), "Arist", font=f_d)[2]
w_aristo_d = d_draw.textbbox((0, 0), "Aristo", font=f_d)[2]
o_mid_x_d = tx_d + (w_arist_d + w_aristo_d) / 2.0
d_wm.paste(leaf_s, (int(o_mid_x_d - 38), ty_d - 18), leaf_s)
d_wm.paste(smile_s, ((900 - sw) // 2, ty_d + th_d + 35), smile_s)

# ---------------------------------------------------------
# 3. USER SPLASH ICON (1024 x 1024)
# ---------------------------------------------------------
u_wm_crop = u_wm.crop(u_wm.getbbox())
u_target_w = 720
u_target_h = int(u_wm_crop.height * (u_target_w / u_wm_crop.width))
u_wm_scaled = u_wm_crop.resize((u_target_w, u_target_h), Image.BICUBIC)
u_splash_icon = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
u_splash_icon.paste(u_wm_scaled, ((1024 - u_target_w) // 2, (1024 - u_target_h) // 2), u_wm_scaled)

# ---------------------------------------------------------
# 4. DELIVERY SPLASH ICON (1024 x 1024)
# ---------------------------------------------------------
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

# ---------------------------------------------------------
# 5. USER ADAPTIVE FOREGROUND (1024 x 1024)
# ---------------------------------------------------------
u_icon_src = Image.open(r'd:\food-project\mobile-user\assets\icon.png').convert('RGBA')
u_fg_canvas = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
for y in range(1024):
    for x in range(1024):
        r, g, b, a = u_icon_src.getpixel((x, y))
        if r > 120 and g < 60 and b < 80:
            continue
        if g > r + 20 and g > b + 20:
            u_fg_canvas.putpixel((x, y), (r, g, b, 255))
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

# Monochrome for User
u_mono = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
for y in range(1024):
    for x in range(1024):
        _, _, _, a = u_adaptive_fg.getpixel((x, y))
        if a > 30:
            u_mono.putpixel((x, y), (255, 255, 255, a))

# Background for User (#B80B3D)
u_bg = Image.new('RGB', (1024, 1024), (184, 11, 61))

# ---------------------------------------------------------
# 6. DELIVERY ADAPTIVE FOREGROUND (1024 x 1024)
# ---------------------------------------------------------
d_icon_src = Image.open(r'd:\food-project\mobile-delivery\assets\icon.png').convert('RGBA')
d_fg_canvas = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
for y in range(1024):
    for x in range(1024):
        r, g, b, a = d_icon_src.getpixel((x, y))
        if b > 100 and r < 60 and g < 110:
            continue
        if r > 160 and g > 160 and b > 160:
            d_fg_canvas.putpixel((x, y), (r, g, b, 255))

d_fg_crop = d_fg_canvas.crop(d_fg_canvas.getbbox())
d_fg_scale = safe_diam / max(d_fg_crop.width, d_fg_crop.height)
d_fg_w = int(d_fg_crop.width * d_fg_scale)
d_fg_h = int(d_fg_crop.height * d_fg_scale)
d_fg_res = d_fg_crop.resize((d_fg_w, d_fg_h), Image.BICUBIC)
d_adaptive_fg = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
d_adaptive_fg.paste(d_fg_res, ((1024 - d_fg_w) // 2, (1024 - d_fg_h) // 2), d_fg_res)

# Monochrome for Delivery
d_mono = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
for y in range(1024):
    for x in range(1024):
        _, _, _, a = d_adaptive_fg.getpixel((x, y))
        if a > 30:
            d_mono.putpixel((x, y), (255, 255, 255, a))

# Background for Delivery (#15498B)
d_bg = Image.new('RGB', (1024, 1024), (21, 73, 139))

# ---------------------------------------------------------
# 7. SAVE TO MOBILE-USER/ASSETS
# ---------------------------------------------------------
user_assets = r'd:\food-project\mobile-user\assets'
u_wm.save(os.path.join(user_assets, 'splash-wordmark-light.png'))
u_splash_icon.save(os.path.join(user_assets, 'splash-icon-light.png'))
u_adaptive_fg.save(os.path.join(user_assets, 'android-icon-foreground.png'))
u_mono.save(os.path.join(user_assets, 'android-icon-monochrome.png'))
u_bg.save(os.path.join(user_assets, 'android-icon-background.png'))
print("mobile-user assets saved successfully!")

# ---------------------------------------------------------
# 8. SAVE TO MOBILE-DELIVERY/ASSETS
# ---------------------------------------------------------
del_assets = r'd:\food-project\mobile-delivery\assets'
d_wm.save(os.path.join(del_assets, 'splash-wordmark-light.png'))
d_splash_icon.save(os.path.join(del_assets, 'splash-icon-light.png'))
d_adaptive_fg.save(os.path.join(del_assets, 'android-icon-foreground.png'))
d_mono.save(os.path.join(del_assets, 'android-icon-monochrome.png'))
d_bg.save(os.path.join(del_assets, 'android-icon-background.png'))
print("mobile-delivery assets saved successfully!")
