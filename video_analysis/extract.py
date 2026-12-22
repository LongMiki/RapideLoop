import sys
sys.path.insert(0,'.video_tools')
import cv2
from PIL import Image,ImageDraw
from pathlib import Path
p=next(Path('.').rglob('*.mp4'))
c=cv2.VideoCapture(str(p)); fps=c.get(cv2.CAP_PROP_FPS); n=c.get(cv2.CAP_PROP_FRAME_COUNT); dur=n/fps
print(dict(fps=fps,frames=n,duration=dur,width=c.get(3),height=c.get(4)))
for batch in range(3):
 out=Image.new('RGB',(1200,1000),'#222222'); d=ImageDraw.Draw(out)
 for j in range(12):
  t=(batch*12+j)*dur/36;c.set(cv2.CAP_PROP_POS_MSEC,t*1000);ok,f=c.read()
  if ok:
   im=Image.fromarray(cv2.cvtColor(f,cv2.COLOR_BGR2RGB));im.thumbnail((400,225));x=j%3*400;y=j//3*250;out.paste(im,(x,y));d.text((x,y+225),f'{t:.1f}s',fill='white')
 out.save(f'video_analysis/contact_{batch}.jpg')
