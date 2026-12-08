import os
import numpy as np
from PIL import Image, ImageDraw

out_dir = r'C:\Users\prathmesh\.gemini\antigravity\brain\b3d92eb7-f32c-4a91-a841-d201397f92de'
rendered_path = os.path.join(out_dir, 'rendered_logo_page.png')
im = Image.open(rendered_path).convert('RGBA')

# Crop to content with small margin
# Content: [253, 2985], [693, 2564]
margin = 40
crop_box = (max(0, 253 - margin), max(0, 693 - margin), min(3240, 2985 + margin), min(3240, 2564 + margin))
logo_crop = im.crop(crop_box)
print("Logo crop size:", logo_crop.size)

# Extract transparent foreground:
# Any pixel close to background (176, 190, 176) becomes transparent
arr = np.array(logo_crop)
bg = np.array([176, 190, 176], dtype=np.float32)
rgb = arr[:, :, :3].astype(np.float32)
dist = np.sqrt(np.sum((rgb - bg) ** 2, axis=2))

# Soft alpha mask for anti-aliasing:
# dist < 8 -> alpha 0
# dist > 25 -> alpha 255
# in between -> smooth transition
alpha = np.clip((dist - 8.0) / (25.0 - 8.0), 0.0, 1.0) * 255.0
arr[:, :, 3] = alpha.astype(np.uint8)
logo_transparent = Image.fromarray(arr, 'RGBA')
logo_transparent.save(os.path.join(out_dir, 'logo_transparent.png'))

# -------------------------------------------------------------------------
# 1. SQUARE ICON (1024 x 1024) - Mobile User Icon
# -------------------------------------------------------------------------
icon_bg_color = (176, 190, 176) # Sage green
icon_1024 = Image.new('RGB', (1024, 1024), icon_bg_color)

# Scale transparent logo to fit inside icon with balanced padding
target_w = 680
target_h = int(logo_transparent.height * (target_w / logo_transparent.width))
logo_scaled = logo_transparent.resize((target_w, target_h), Image.BICUBIC)

icon_1024.paste(logo_scaled, ((1024 - target_w) // 2, (1024 - target_h) // 2), logo_scaled)
icon_1024.save(os.path.join(out_dir, 'preview_user_icon_square.png'))

# -------------------------------------------------------------------------
# 2. ADAPTIVE FOREGROUND (1024 x 1024) - Safe Zone ~ 500 - 520 px wide
# -------------------------------------------------------------------------
fg_1024 = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
fg_w = 520
fg_h = int(logo_transparent.height * (fg_w / logo_transparent.width))
logo_fg_scaled = logo_transparent.resize((fg_w, fg_h), Image.BICUBIC)

fg_1024.paste(logo_fg_scaled, ((1024 - fg_w) // 2, (1024 - fg_h) // 2), logo_fg_scaled)
fg_1024.save(os.path.join(out_dir, 'preview_android_icon_foreground.png'))

# Circular preview (Android launcher circular mask)
mask = Image.new('L', (1024, 1024), 0)
d_mask = ImageDraw.Draw(mask)
d_mask.ellipse([(172, 172), (852, 852)], fill=255) # 680px diameter circle

circle_bg = Image.new('RGB', (1024, 1024), icon_bg_color)
circle_bg.paste(fg_1024, (0, 0), fg_1024)

circle_preview = Image.new('RGB', (1024, 1024), (30, 30, 30))
circle_preview.paste(circle_bg, (0, 0), mask)
circle_preview.save(os.path.join(out_dir, 'preview_user_icon_circle.png'))

# -------------------------------------------------------------------------
# 3. SPLASH ICON (1024 x 1024)
# -------------------------------------------------------------------------
# On splash, we can show the logo centered at 640px width
splash_1024 = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
sp_w = 640
sp_h = int(logo_transparent.height * (sp_w / logo_transparent.width))
logo_sp_scaled = logo_transparent.resize((sp_w, sp_h), Image.BICUBIC)
splash_1024.paste(logo_sp_scaled, ((1024 - sp_w) // 2, (1024 - sp_h) // 2), logo_sp_scaled)
splash_1024.save(os.path.join(out_dir, 'preview_splash_icon.png'))

# Splash on sage green preview
splash_preview = Image.new('RGB', (1024, 1024), icon_bg_color)
splash_preview.paste(splash_1024, (0, 0), splash_1024)
splash_preview.save(os.path.join(out_dir, 'preview_splash_on_sage.png'))

print("All preview assets generated successfully!")
