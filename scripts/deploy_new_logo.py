import os
import numpy as np
from PIL import Image, ImageDraw

out_dir = r'C:\Users\prathmesh\.gemini\antigravity\brain\b3d92eb7-f32c-4a91-a841-d201397f92de'
user_assets = r'd:\food-project\mobile-user\assets'
user_img_dir = r'd:\food-project\mobile-user\src\assets\public\images'
frontend_public = r'd:\food-project\Frontend\public'

rendered_path = os.path.join(out_dir, 'rendered_logo_page.png')
im = Image.open(rendered_path).convert('RGBA')

# Content bounding box with margin
margin = 40
crop_box = (max(0, 253 - margin), max(0, 693 - margin), min(3240, 2985 + margin), min(3240, 2564 + margin))
logo_crop = im.crop(crop_box)

# Extract transparent foreground
arr = np.array(logo_crop)
bg = np.array([176, 190, 176], dtype=np.float32)
rgb = arr[:, :, :3].astype(np.float32)
dist = np.sqrt(np.sum((rgb - bg) ** 2, axis=2))
alpha = np.clip((dist - 8.0) / (25.0 - 8.0), 0.0, 1.0) * 255.0
arr[:, :, 3] = alpha.astype(np.uint8)
logo_transparent = Image.fromarray(arr, 'RGBA')

icon_bg_color = (176, 190, 176) # Sage green #B0BEB0

# -------------------------------------------------------------------------
# 1. SQUARE ICON (1024 x 1024)
# -------------------------------------------------------------------------
icon_1024 = Image.new('RGB', (1024, 1024), icon_bg_color)
target_w = 680
target_h = int(logo_transparent.height * (target_w / logo_transparent.width))
logo_scaled = logo_transparent.resize((target_w, target_h), Image.BICUBIC)
icon_1024.paste(logo_scaled, ((1024 - target_w) // 2, (1024 - target_h) // 2), logo_scaled)
icon_1024.save(os.path.join(user_assets, 'icon.png'))
print("Saved icon.png")

# -------------------------------------------------------------------------
# 2. ADAPTIVE FOREGROUND (1024 x 1024) - Safe Zone ~ 530px
# -------------------------------------------------------------------------
fg_1024 = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
fg_w = 530
fg_h = int(logo_transparent.height * (fg_w / logo_transparent.width))
logo_fg_scaled = logo_transparent.resize((fg_w, fg_h), Image.BICUBIC)
fg_1024.paste(logo_fg_scaled, ((1024 - fg_w) // 2, (1024 - fg_h) // 2), logo_fg_scaled)
fg_1024.save(os.path.join(user_assets, 'android-icon-foreground.png'))
print("Saved android-icon-foreground.png")

# -------------------------------------------------------------------------
# 3. ADAPTIVE BACKGROUND (1024 x 1024) - Solid Sage Green
# -------------------------------------------------------------------------
bg_1024 = Image.new('RGB', (1024, 1024), icon_bg_color)
bg_1024.save(os.path.join(user_assets, 'android-icon-background.png'))
print("Saved android-icon-background.png")

# -------------------------------------------------------------------------
# 4. MONOCHROME SILHOUETTE (1024 x 1024)
# -------------------------------------------------------------------------
mono_1024 = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
for y in range(1024):
    for x in range(1024):
        _, _, _, a = fg_1024.getpixel((x, y))
        if a > 30:
            mono_1024.putpixel((x, y), (255, 255, 255, a))
mono_1024.save(os.path.join(user_assets, 'android-icon-monochrome.png'))
print("Saved android-icon-monochrome.png")

# -------------------------------------------------------------------------
# 5. SPLASH ICON (1024 x 1024) - For Native Splash Screen
# -------------------------------------------------------------------------
splash_1024 = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
sp_w = 716
sp_h = int(logo_transparent.height * (sp_w / logo_transparent.width))
logo_sp_scaled = logo_transparent.resize((sp_w, sp_h), Image.BICUBIC)
splash_1024.paste(logo_sp_scaled, ((1024 - sp_w) // 2, (1024 - sp_h) // 2), logo_sp_scaled)
splash_1024.save(os.path.join(user_assets, 'splash-icon-light.png'))
print("Saved splash-icon-light.png")

# -------------------------------------------------------------------------
# 6. SPLASH WORDMARK (900 x 421) - For Animated Splash
# -------------------------------------------------------------------------
wm_900 = Image.new('RGBA', (900, 421), (0, 0, 0, 0))
wm_w = 630
wm_h = int(logo_transparent.height * (wm_w / logo_transparent.width))
logo_wm_scaled = logo_transparent.resize((wm_w, wm_h), Image.BICUBIC)
wm_900.paste(logo_wm_scaled, ((900 - wm_w) // 2, (421 - wm_h) // 2), logo_wm_scaled)
wm_900.save(os.path.join(user_assets, 'splash-wordmark-light.png'))
print("Saved splash-wordmark-light.png")

# -------------------------------------------------------------------------
# 7. IN-APP BRAND LOGOS (WEBP)
# -------------------------------------------------------------------------
# Web banner / logo: 800 x 540 transparent
logo_transparent.save(os.path.join(user_img_dir, 'ariston-logo.webp'), 'WEBP', quality=95)
logo_transparent.save(os.path.join(frontend_public, 'logo.webp'), 'WEBP', quality=95)

# Square icon: 512 x 512
icon_512 = icon_1024.resize((512, 512), Image.BICUBIC)
icon_512.save(os.path.join(frontend_public, 'logo-icon.webp'), 'WEBP', quality=95)
print("Saved in-app and web logo webp files.")

print("All logo assets deployed successfully!")
