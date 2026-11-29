#!/bin/bash
# Видео «оформление»: 50 вариантов gallery.html?n=0..49 по 1,4 с, склеены подряд. bash look_clip.sh <выход.mp4>
set -e; cd "$(dirname "$0")"; L=work/look_parts; mkdir -p $L
for n in $(seq 0 49); do [ -f $L/$(printf %02d $n).mp4 ] && continue; RESUME=1 node ../cinema/render.mjs . "gallery.html?n=$n" 1.4 lk$n >/dev/null; mv lk${n}_silent.mp4 $L/$(printf %02d $n).mp4; rm -rf frames_lk$n; done
ls $L/*.mp4 | sed "s|^|file '$PWD/|;s|$|'|" > $L/list.txt
ffmpeg -v error -y -f concat -safe 0 -i $L/list.txt -c copy "$1"
