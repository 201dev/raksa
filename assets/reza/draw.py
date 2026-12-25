"""Reza — original parametric SVG illustration. Python 3, no inputs or libraries needed."""
from pathlib import Path
from contextlib import contextmanager
from html import escape
from itertools import count
out=Path(__file__).parent
ink='#19352F'; fur='#AD9988'; dark='#443C38'; vanilla='#FFF2D8'; white='#FFFDF4'; pine='#236B52'; mint='#A8D5BA'; gold='#F5B84B'; pink='#ED865D'; paper='#FAF8F2'
width=2.55
buf=[]
serial=count()
def emit(s):buf.append(s+'\n')
def ident(name):return f'id="r{next(serial):04}-{name}" inkscape:label="{name}"'
@contextmanager
def group(name,t=''):
 emit(f'<g {ident(name)} transform="{t or "translate(0 0)"}">')
 yield
 emit('</g>')
def style(f,s,w):return f'fill="{f}" stroke="{s}" stroke-width="{w}"'
def p(d,f='none',s=ink,w=width):emit(f'<path d="{d}" {style(f,s,w)}/>')
def flat(d,f):p(d,f,'none',0)
def line(d,s=ink,w=width):p(d,'none',s,w)
def ellipse(x,y,a,b,c,s='none',w=width,rot=0):emit(f'<ellipse cx="{x}" cy="{y}" rx="{a}" ry="{b}" transform="rotate({rot} {x} {y})" {style(c,s,w)}/>')
def dot(x,y,r,c,s='none',w=width):ellipse(x,y,r,r,c,s,w)
def rect(x,y,W,H,R,c,s='none',w=width):emit(f'<rect x="{x}" y="{y}" width="{W}" height="{H}" rx="{R}" {style(c,s,w)}/>')
def txt(x,y,copy,size,c=ink,weight=750,anchor='start',space=0):
 emit(f'<text x="{x}" y="{y}" font-family="Nunito, DejaVu Sans, sans-serif" font-size="{size}" font-weight="{weight}" letter-spacing="{space}" text-anchor="{anchor}" fill="{c}">{escape(copy)}</text>')
def tr(x=0,y=0,s=1,a=0):return f'translate({x} {y}) rotate({a}) scale({s})'
def star(x,y,r,c=gold):
 with group('Spark',tr(x,y,r/20)):flat('M0 -24 Q3 -3 18 0 Q3 3 0 24 Q-3 3 -18 0 Q-3 -3 0 -24',c)
def rays(x,y,a=0,c=gold):
 with group('Surprise',tr(x,y,1,a)):line('M-10 0L-31 -4M-3 -13L-23 -30M10 -22L5 -42',c,7)
def cube(x,y,s=1,c=gold):
 with group('Parcel',tr(x,y,s)):line('M0 -13L12 -6V7L0 14L-12 7V-6ZM-12 -6L0 1L12 -6M0 1V14M-6 -9.5L6 -2.5V2',c,2.7)
def tail(t=''):
 with group('Ekor',t):
  d='M30 186C104 211 126 179 130 129C134 81 164 49 199 57C241 66 251 129 228 178C207 224 154 265 36 214Z'
  p(d,fur)
  flat('M145 81C179 73 222 97 239 128C242 92 227 62 199 57C177 52 158 62 145 81Z',dark)
  flat('M131 112Q173 104 229 176Q221 194 204 208Q175 158 128 149Z',dark)
  flat('M121 173Q155 191 171 229Q152 235 135 235Q124 207 104 191Q115 183 121 173Z',dark)
  line(d)
def ear(x,y,a,back=False):
 with group('Telinga',tr(x,y,1,a)):
  p('M-37 20C-48 -24 -31 -62 -16 -66C3 -71 41 -37 43 0L35 25Z',fur)
  if not back:
   flat('M-28 10C-32 -25 -20 -53 -11 -52C2 -48 29 -23 32 6Z',vanilla)
   flat('M-19 10Q-21 -27 -10 -39Q9 -26 21 7Z',dark)
def eyes(m):
 for sign in (-1,1):
  with group('Mata-Kiri' if sign==-1 else 'Mata-Kanan',f'translate({sign*49} 0)'):
   closed=m in ('cheer','party') or (m in ('wink','search') and sign==1)
   if closed:
    line('M-18 5Q-2 -16 18 5' if m!='wink' else 'M15 -7L-12 3L16 9',vanilla,5)
   else:
    rx,ry=(24,27) if m=='please' else (20,23)
    ellipse(0,0,rx,ry,white)
    dx,dy=((-6,-6) if m=='think' else (4,-6) if m=='idea' else (-sign*5,1))
    ellipse(dx,dy,rx-5,ry-4,ink)
    if m=='please':
     star(dx-4,dy-7,8,white);dot(dx+6,dy+8,3.5,white)
    else: dot(dx-5,dy-7,4.2,white)
   with group('Alis',f'scale({sign} 1)'):
    if m=='think':line('M-18 -27Q-5 -25 14 -41' if sign==-1 else 'M-12 -42Q3 -57 18 -43',vanilla,6)
    elif m=='please':line('M-18 -45Q-7 -31 14 -31',vanilla,6)
    else:flat('M-17 -32Q-13 -45 -2 -44Q13 -43 18 -34Q2 -39 -17 -32',vanilla)
def face(m):
 eyes(m)
 with group('Moncong'):
  flat('M-14 21C-12 12 12 12 14 21C15 26 6 33 0 33C-6 33 -15 26 -14 21',ink)
  if m in ('cheer','party','idea','wink'):
   p('M-36 35Q1 50 36 35C29 83 -24 84 -36 35Z',ink)
   flat('M-23 57Q-1 41 23 57Q2 81 -23 57Z',pink)
   if m!='wink':flat('M-25 40L-18 48L-13 42Z M25 40L18 48L13 42Z',white)
  elif m=='search':ellipse(0,49,9,11,ink)
  elif m=='think':line('M-13 51Q0 40 13 50',ink,3.3)
  else:line('M-20 42Q0 60 20 42',ink,3.5)
  if m in ('please','wink','party','cheer'):
   for i in (-1,1):
    with group('Pipi',f'scale({i} 1)'):line('M48 45L53 39M57 46L62 40M66 45L71 39',pink,3.3)
def head(m='calm',a=0,mode='front'):
 with group('Kepala',f'rotate({a})'):
  if mode=='side':profile();return
  side=mode=='quarter';back=mode=='back'
  ear(-93 if not side else -82,-60,-22,back)
  ear(90 if not side else 76,-60,22,back)
  d='M-118 -28C-106 -74 -69 -95 -25 -99Q-18 -111 2 -118L-3 -104Q15 -115 31 -110L21 -100Q97 -95 118 -28Q129 -6 149 -1Q147 8 132 14L154 26Q146 40 124 43L135 51Q106 85 0 91Q-106 85 -135 51L-124 43Q-146 40 -154 26L-132 14Q-147 8 -149 -1Q-129 -6 -118 -28Z'
  if side:d='M-122 -29C-110 -75 -78 -94 -48 -98Q-41 -111 -20 -118L-26 -104Q-9 -115 8 -110L-2 -100C61 -100 99 -77 115 -34Q126 -7 147 -1Q145 9 130 14L151 26Q142 40 121 43L132 51Q89 90 -29 90Q-104 89 -132 57Q-146 37 -122 -29Z'
  p(d,fur)
  if back:return
  if side:
   flat('M-130 0Q-120 -22 -99 -36Q-78 -56 -54 -17Q-22 -61 31 -33Q63 -19 85 9L116 26L99 32L127 51Q85 85 -29 89Q-102 87 -131 56Q-143 43 -130 0',vanilla)
   flat('M-126 4Q-116 -44 -89 -32Q-70 -23 -63 6Q-88 43 -129 28Z M-39 4Q-22 -46 15 -34Q39 -29 64 -5L91 9Q54 48 11 23Q-15 6 -39 4Z',dark)
   for x,r in [(-90,14),(8,19)]:
    ellipse(x,0,r,22,white);ellipse(x-4,1,r-4,18,ink);dot(x-7,-6,3.8,white)
   flat('M-122 33Q-87 17 -62 20L-29 45L-94 57Z',vanilla)
   ellipse(-68,23,14,9,ink);line('M-81 43Q-65 59 -44 42',ink,3.5)
   return
  flat('M-151 26Q-125 18 -90 -19Q-51 -56 -22 -19L0 3L22 -19Q51 -56 90 -19Q125 18 151 26Q142 39 121 43L133 51Q106 84 0 90Q-106 84 -133 51L-121 43Q-142 39 -151 26',vanilla)
  for sign in (-1,1):
   with group('Topeng',f'scale({sign} 1)'):
    flat('M4 9Q19 -40 52 -36C81 -35 92 -5 122 3C101 38 69 40 40 22Q17 10 4 9',dark)
  line(d);face(m)
def profile():
 ear(-44,-54,-15,True)
 p('M-103 -26Q-97 -73 -65 -87Q-57 -105 -35 -112L-42 -98Q-23 -109 -10 -105L-18 -94Q73 -97 100 -30Q112 -6 133 0L117 9L139 21L116 32L126 40Q87 87 -12 90Q-85 89 -117 53Q-148 26 -118 16Z',fur)
 flat('M-113 13Q-99 -49 -58 -36Q-24 -25 -10 8L32 27L15 30L51 44Q26 69 -12 89Q-83 88 -116 52Q-147 26 -113 13Z',vanilla)
 flat('M-113 16Q-86 -72 -38 -15L-6 8Q-36 33 -63 28Q-84 13 -113 16',dark)
 ellipse(-76,-1,17,23,white);ellipse(-81,-1,12,19,ink);dot(-86,-9,3.7,white)
 ellipse(-125,23,13,9,ink);line('M-116 53Q-97 58 -87 44',ink,3.2)
 with group('Telinga-profil'):
  p('M11 -45C13 -74 41 -112 61 -109C79 -104 88 -57 80 -35',fur)
  flat('M21 -47C23 -70 44 -99 58 -97Q76 -83 70 -40Z',vanilla)
  flat('M31 -46Q40 -81 56 -84Q66 -70 62 -42Z',dark)
def foot(x,y,mode='front'):
 with group('Kaki-'+mode,tr(x,y)):
  p('M-25 -43Q-27 -19 -25 5H25Q27 -19 25 -43Z',fur)
  if mode=='front':
   p('M-26 -10C-34 -4 -37 9 -30 16Q-25 21 0 21Q25 21 30 16C37 9 34 -4 26 -10Q0 -16 -26 -10Z',dark)
   line('M-10 20Q-12 14 -9 10M10 20Q12 14 9 10',ink,2)
  elif mode=='back':
   p('M-25 -9Q-32 0 -30 11Q-29 20 -15 20H15Q29 20 30 11Q32 0 25 -9Q0 -4 -25 -9Z',dark)
  elif mode=='quarter':
   p('M-25 -10Q-41 -5 -39 10Q-38 20 -19 20H14Q31 20 29 6L25 -8Q6 -15 -25 -10Z',dark)
   line('M-24 19Q-27 12 -23 8M-8 20Q-10 14 -7 10',ink,2)
  else:
   p('M-25 -9C-42 -6 -48 3 -45 12Q-43 20 -30 20H16Q29 20 28 8L25 -9Q1 -2 -25 -9Z',dark)
   line('M-33 19Q-35 13 -30 9M-21 20Q-23 14 -18 10',ink,2)
def arm(t='',profile=False):
 with group('Lengan',t):
  if profile:
   p('M-22 119Q-22 138 -25 154L15 163Q24 142 21 118Z',fur)
   p('M-26 129C-34 80 33 78 25 136Q0 126 -26 129Z',vanilla)
   line('M-26 122Q2 119 25 129',ink,1.55)
   p('M-24 146C-35 157 -34 175 -24 177C-16 193 19 187 19 155Q-3 146 -24 146Z',dark)
   line('M-24 177L-24 170M-12 184L-11 177',ink,2)
  else:
   p('M-116 124Q-125 144 -121 167L-85 168L-79 119Z',fur)
   p('M-121 130Q-115 96 -75 91L-65 129L-86 141Q-103 132 -121 130Z',vanilla)
   line('M-119 123Q-99 126 -84 134',ink,1.55)
   p('M-121 148Q-131 166 -119 179Q-105 191 -87 179L-85 155Q-99 148 -121 148Z',dark)
   line('M-111 183Q-115 179 -114 174M-99 184L-101 176',ink,1.95)
def vest(mode='front'):
 with group('Seragam'):
  if mode=='side':
   p('M-51 69Q-86 113 -72 196Q-9 209 77 196Q73 109 36 70Z',pine)
   line('M-47 84Q-74 135 -61 197',gold,3)
   cube(-47,124,.67)
   arm('translate(9 -1)',True);return
  p('M-54 68Q-99 105 -88 196Q-58 206 0 196Q58 206 88 196Q99 105 54 68Z',pine)
  if mode=='back':
   cube(0,130,1.8,mint);line('M-88 184Q0 197 88 184',mint,2);return
  shift=-31 if mode=='quarter' else 0
  with group('Rompi',tr(shift,0)):
   p('M-17 76Q-6 121 -12 197H12Q6 121 17 76Z',vanilla)
   line('M-24 82Q-14 120 -20 195M24 82Q14 120 20 195',gold,3)
   cube(45 if shift else 52,120,.92)
   rect(32,147,44,37,9,pine,ink,2);line('M33 158H75',ink,2)
   if not shift:rect(-76,147,44,37,9,pine,ink,2);line('M-75 158H-33',ink,2)
def stand(mode):
 with group('Reza-'+mode):
  if mode!='back':tail('translate(24 -6) scale(.94 .94)' if mode!='side' else 'translate(-4 -3) scale(.95 .97)')
  if mode=='side':
   foot(16,239,'side');foot(-16,244,'side')
   p('M-63 170Q-78 225 -9 222Q57 225 67 174Z',fur)
  else:
   foot(-42,244,mode)
   foot(42,244,mode)
   p('M-82 174Q-87 205 -63 216Q0 235 63 216Q87 205 82 174Z',fur)
   arm('translate(12 0)' if mode=='quarter' else '')
   if mode!='quarter':arm('scale(-1 1)')
  vest(mode)
  if mode=='back':
   with group('Ekor-belakang'):
    k='M28 217Q31 251 -6 254C-80 259 -146 223 -158 158C-170 90 -113 71 -87 112C-64 148 -90 195 -9 195Q22 195 28 217Z'
    p(k,fur)
    flat('M-158 158C-170 90 -113 71 -87 112Q-135 105 -158 158',dark)
    flat('M-145 191Q-127 145 -80 137Q-79 155 -69 168Q-101 171 -121 219Z',dark)
    flat('M-86 240Q-82 204 -52 184Q-39 193 -21 194Q-45 215 -44 251Z',dark)
    line(k)
  if mode=='quarter':arm('translate(72 0) rotate(-5 0 123)',True)
  head(mode=mode)
def fist(x,y,a=0,s=1):
 with group('Kepalan',tr(x,y,s,a)):
  p('M-30 -8C-31 -19 -25 -26 -16 -25C-12 -34 -1 -35 5 -28C12 -32 23 -26 22 -14L21 -9C35 -7 36 5 30 16C25 26 15 31 0 31C-20 31 -33 16 -30 -8Z',dark)
  line('M21 -9Q11 -12 2 -5C-8 2 0 14 9 9L15 6M-16 -25L-15 -14M5 -28L6 -17',ink,2.2)
def up(t=''):
 with group('Semangat',t):
  p('M-109 95Q-129 81 -135 62L-167 78Q-162 108 -133 128L-109 120Z',fur)
  p('M-37 69Q-85 105 -110 89Q-131 100 -135 129Q-110 149 -70 141Z',vanilla)
  line('M-103 92Q-124 107 -127 134',ink,1.65)
  fist(-155,65,-20,.93)
def board():
 with group('Daftar-pesanan','translate(111 149) rotate(9) scale(.89)'):
  rect(-52,-68,104,135,10,gold,ink)
  rect(-43,-58,86,114,5,white,ink,1.8)
  p('M-23 -50V-65H-9C-9 -81 9 -81 9 -65H23V-50Z',mint)
  dot(0,-67,2.6,ink)
  for i in [-25,4,33]:
   with group('Centang',tr(0,i)):
    rect(-32,-9,18,18,4,pine)
    line('M-28 0L-24 4L-17 -4',white,2.6)
    line('M-4 0H25',ink,3)
  with group('Genggam-papan'):
   p('M52 -16C70 -14 76 -1 73 12Q70 33 52 37L40 37C30 37 25 33 26 24C18 21 16 12 22 7C17 -1 22 -9 30 -10Q33 -19 52 -16Z',dark)
   line('M30 -10Q37 -12 46 -9M22 7Q31 4 43 7M26 24Q34 21 43 24',ink,2.2)
def hero():
 with group('Reza-Hero'):
  tail('translate(18 -75) rotate(-12 153 105) scale(1.08 1.08)')
  with group('Langkah',tr(48,245,1,-5)):
   foot(0,0)
  p('M-74 160Q-93 227 -33 222Q-1 224 64 212L71 170Z',fur)
  up('translate(-18 10)')
  with group('Lengan-kanan','translate(0 8) scale(.88)'):
   p('M86 103C131 80 198 106 201 155C204 187 184 198 153 202L118 173Z',fur)
   p('M53 84Q95 73 138 100L122 155L68 140Z',vanilla)
  vest()
  with group('Telapak',tr(-55,217,.78,-12)):
   ellipse(0,0,50,63,fur,ink)
   ellipse(-4,3,45,58,dark,ink)
   ellipse(-5,15,22,24,fur)
   for x,y,a in [(-26,-15,-25),(-8,-29,0),(14,-21,25)]:ellipse(x,y,7.5,11,fur,rot=a)
  head('cheer',-7)
  board()
def bulb():
 with group('Ide',tr(-183,5,.79,-19)):
  p('M-17 24C-18 7 -35 5 -35 -19C-35 -66 35 -66 35 -19C35 5 18 7 17 24Z',gold)
  line('M-6 24V-8Q-19 -22 -21 -10Q-21 2 0 -6Q21 2 21 -10Q19 -22 6 -8V24',ink,2)
  rect(-16,22,32,19,6,mint,ink);line('M-16 31H16M-6 45H6',ink,3)
  for a in (-90,-45,0,45,90):
   with group('Cahaya',f'rotate({a} 0 -19)'):line('M0 -66V-79',gold,5)
def bust(m):
 with group('Reza-'+m):
  if m=='party':
   up('translate(-15 12)');up('translate(15 12) scale(-1 1)')
   for x,y,a,c in [(-183,-36,20,pine),(-163,-101,-25,gold),(164,-59,33,gold),(206,-14,60,pink),(-217,115,15,pink),(207,135,-30,pine)]:
    with group('Konfeti',tr(x,y,1,a)):rect(-6,-12,12,24,2,c)
  if m!='party':
   for sign in [1,-1]:
    with group('Lengan-baju',f'scale({sign} 1)'):
     if m=='please' or (sign==1 and m!='wink'):
      p('M-65 85Q-110 88 -121 139L-86 163L-60 140Z',vanilla)
      line('M-118 129Q-101 136 -83 151',ink,1.7)
     elif m=='wink' and sign==1:
      p('M-65 81Q-81 91 -108 86Q-120 105 -118 130Q-103 142 -79 143Z',vanilla)
      line('M-101 87Q-113 108 -110 134',ink,1.7)
     else:
      p('M-68 86Q-111 95 -116 149Q-101 160 -79 165L-64 130Z',vanilla)
      line('M-114 141Q-97 153 -80 156',ink,1.7)
  p('M-70 77Q-90 107 -87 162Q0 190 87 162Q90 107 70 77Z',pine)
  p('M-16 77Q-8 112 -11 174H11Q8 112 16 77Z',vanilla)
  line('M-23 87Q-16 118 -19 171M23 87Q16 118 19 171',gold,3)
  if m!='please':cube(50,130)
  head(m,{'wink':7,'search':-6,'think':-10,'please':4,'party':-4,'idea':5}[m])
  if m=='wink':
   rays(-172,-50,-7)
   with group('Salam'):
    p('M-108 86Q-125 81 -119 38L-155 33Q-167 109 -118 130Q-118 102 -108 86Z',fur)
    with group('Salam-telapak','translate(2 9) scale(.96)'):
     p('M-168 44Q-189 12 -155 -17L-111 -41C-94 -51 -86 -33 -97 -24L-121 0Q-107 -5 -107 8Q-93 10 -100 23C-104 32 -118 35 -126 49Q-146 41 -168 44Z',dark)
     line('M-121 0L-136 10M-107 8L-123 18',ink,2)
  if m=='search':
   with group('Lengan-detektif'):
    p('M-118 102Q-105 114 -86 127Q-80 140 -91 153C-114 165 -144 139 -141 111Z',fur)
   with group('Kaca-pembesar','rotate(32 -58 5) translate(-8 1)'):
    rect(-60,53,20,112,8,pine,ink)
    dot(-50,5,59,gold,ink);dot(-50,5,50,dark,ink)
    ellipse(-48,5,33,40,white);ellipse(-39,7,23,33,ink);dot(-46,-4,7,white)
    line('M-89 0Q-86 -17 -75 -24',mint,3)
    with group('Genggam-gagang'):
     p('M-66 141C-90 131 -86 101 -67 95Q-59 90 -47 93Q-37 92 -35 103Q-23 107 -28 119Q-24 133 -39 139C-45 148 -60 149 -66 141Z',dark)
     line('M-35 103L-49 105M-28 119L-43 120M-39 139L-53 137M-69 123C-69 100 -48 107 -53 120L-54 126',ink,2.1)
   rays(157,-62,79)
  if m=='think':
   p('M-104 132C-108 163 -77 175 -50 141L-22 109L-55 87C-77 107 -98 113 -104 132Z',fur)
   p('M-61 100Q-69 82 -54 67L-32 52C-19 43 -10 56 -21 66L-28 73Q-13 66 -6 76Q10 76 6 94Q3 119 -31 120Q-49 115 -61 100Z',dark)
   line('M-6 76L-11 86M-28 73L-32 82',ink,2)
   line('M144 -91C153 -128 216 -104 181 -76Q166 -66 168 -51',gold,11);dot(169,-31,7,gold)
  if m=='idea':
   bulb()
   p('M-94 117Q-107 115 -115 97L-147 109C-139 150 -104 167 -86 149Q-81 130 -94 117Z',fur)
   with group('Telunjuk','translate(12 4) scale(.97)'):
    p('M-159 123Q-177 112 -174 89L-181 62C-185 46 -166 45 -162 59L-154 79Q-142 69 -133 81Q-113 81 -118 103Q-119 114 -131 124Q-144 130 -159 123Z',dark)
    line('M-154 79Q-164 90 -148 95M-133 81Q-153 96 -136 102',ink,2)
   star(166,61,21)
  if m=='please':
   for i in (-1,1):
    with group('Memohon',f'scale({i} 1)'):
     p('M102 125C122 158 92 171 40 161Q20 158 30 133Q35 124 55 127C80 130 92 111 102 125Z',fur)
     p('M35 156C8 155 0 126 0 100Q1 79 14 88Q26 85 29 97Q41 96 42 119L53 131Q51 147 35 156Z',dark)
     line('M14 88L15 105M29 97L29 111',ink,2)
   star(-144,82,16);star(159,-56,19);star(180,-37,8)
def save(file,box):
 x,y,w,h=box
 (out/(file+'.svg')).write_text(f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="{w}" height="{h}" viewBox="{x} {y} {w} {h}" stroke-linejoin="round" stroke-linecap="round">\n'+''.join(buf)+'</svg>\n')
def wordmark():
 with group('Reza-lettering','translate(121 252) rotate(-6) scale(1.12)'):
  line('M-12 15Q26 -18 88 -8C159 6 107 65 23 69M43 0L12 133M36 68Q70 128 117 143',vanilla,32)
  line('M119 89C198 83 186 29 157 43C114 57 88 169 190 111',vanilla,27)
  line('M213 49Q243 41 282 44L207 123Q252 112 286 121',vanilla,27)
  line('M385 48C342 8 276 111 317 123Q346 129 385 51Q355 141 404 112',vanilla,27)
  flat('M148 176Q239 140 399 153C425 155 421 175 405 173Q296 157 148 176',gold)
def heading(y,n,title):
 with group('Bagian-'+n):
  rect(64,y-31,64,43,21,pine);txt(96,y-1,n,23,white,700,'middle')
  txt(150,y,title,34,ink,800,'start',-1)
  line(f'M510 {y-12}H1370',mint,2)
def build():
 poses=['front','side','back','quarter']
 names=['Depan','Samping','Belakang','Serong']
 expr=['wink','search','think','idea','please','party']
 labels=['Siap','Menyelidiki','Berpikir','Dapat ide','Menunggu','Berhasil']
 art={}
 for j,m in enumerate(['hero']+poses+expr):
  buf.clear()
  if m=='hero':hero();box=(-224,-150,541,442);name='Hero'
  elif m in poses:stand(m);box=(-192 if m!='back' else -227,-145,464,435);name=names[j-1]
  else:bust(m);box=(-260,-151,520,346);name=labels[j-5].replace(' ','-')
  art[m]=''.join(buf)
  save(f'{j:02}-Reza-{name}',box)
 buf.clear()
 rect(0,0,1440,2140,0,paper)
 with group('Banner'):
  rect(36,36,1368,556,52,pine)
  for x,y,r in [(648,141,17),(1306,153,25),(1342,200,10),(137,431,12),(562,162,15)]:star(x,y,r)
  cube(133,129,1.6,gold);txt(173,142,'RAKSA',36,white,850,'start',6)
  wordmark()
  txt(120,492,'Si rakun penjaga pesanan',31,vanilla,650)
  rays(737,286,-7);rays(811,551,-40)
  ellipse(960,629,183,12,mint)
  with group('Pose-utama',tr(984,252,1.36,5)):emit(art['hero'])
 heading(711,'01','Turnaround view')
 for y in [777,901,989,1122]:
  emit(f'<path d="M65 {y}H1375" stroke="#C9D9CD" stroke-width="1.6" stroke-dasharray="10 10"/>')
 for i,(m,x) in enumerate(zip(poses,[175,529,896,1186])):
  with group(m,tr(x-6,892,.87)):emit(art[m])
  txt(x+14,1172,names[i],25,ink,700,'middle')
 heading(1268,'02','Ekspresi Reza')
 for i,m in enumerate(expr):
  x=264+i%3*456;y=1438+i//3*360
  with group(m,tr(x,y,.84)):emit(art[m])
  txt(x,y+187,labels[i],26,ink,700,'middle')
 line('M68 2031H1372',mint,2)
 txt(70,2096,'Forest & Honey',28,ink,750)
 for j,c in enumerate([pine,mint,gold,fur,ink]):
  x=403+j*199;rect(x,2060,51,51,14,c);txt(x+64,2094,c,20,ink,600)
 save('Reza-Character-Sheet',(0,0,1440,2140))
if __name__=='__main__':build()
