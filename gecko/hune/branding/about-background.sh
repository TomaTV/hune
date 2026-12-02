#!/bin/sh
# Builds about-background.png (1280x640), the About dialog's backdrop:
# night sky over a dune, in .da/tokens.css night colours. Original work.
# Needs ImageMagick. Run from gecko/: sh hune/branding/about-background.sh
set -e
out=hune/branding/about-background.png
convert -size 1280x640 gradient:'#1B1530'-'#0E0C11' \
  \( -size 1280x640 xc:none -fill 'rgba(169,155,230,0.30)' -draw 'ellipse 640,560 560,200 0,360' -blur 0x90 \) -compose over -composite \
  -fill '#15121A' -draw "path 'M 0,520 C 260,440 520,470 760,500 C 980,528 1140,470 1280,430 L 1280,640 L 0,640 Z'" \
  -fill '#120F17' -draw "path 'M 0,580 C 300,540 620,600 900,570 C 1080,552 1200,560 1280,548 L 1280,640 L 0,640 Z'" \
  -fill 'rgba(243,234,223,0.75)' \
  -draw 'circle 112,84 113,84' -draw 'circle 300,40 301,40' -draw 'circle 486,128 487,128' \
  -draw 'circle 660,60 661.5,60' -draw 'circle 842,150 843,150' -draw 'circle 1010,52 1011,52' \
  -draw 'circle 1180,118 1181,118' -draw 'circle 206,210 207,210' -draw 'circle 744,236 745,236' \
  -fill 'rgba(243,234,223,0.4)' \
  -draw 'circle 400,260 401,260' -draw 'circle 950,280 951,280' -draw 'circle 1100,230 1101,230' \
  -draw 'circle 58,300 59,300' -draw 'circle 580,190 581,190' \
  -strip "$out"
echo "$out"
