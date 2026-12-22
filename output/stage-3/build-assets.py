"""Generate editable SVG diagrams and a report board from actual prototype screenshots."""
from pathlib import Path
from html import escape
import base64
import json
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / '.video_tools'))
from PIL import Image

ROOT=Path(__file__).parent
A=ROOT/'assets'
A.mkdir(exist_ok=True)
FONT="'Microsoft YaHei','Source Han Sans SC',sans-serif"
def start(w,h,title):
    return [f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img" aria-label="{title}"><defs><marker id="arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0 0L8 3L0 6Z" fill="#8e83b2"/></marker></defs><rect width="100%" height="100%" fill="#F6F7FB"/><g font-family="{FONT}">']
def text(parts,x,y,s,size=20,color='#172033',weight=400):
    parts.append(f'<text x="{x}" y="{y}" font-size="{size}" fill="{color}" font-weight="{weight}">{escape(s)}</text>')
def box(parts,x,y,w,h,title,lines=(),fill='#fff',stroke='#e4e7ee'):
    parts.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="14" fill="{fill}" stroke="{stroke}"/>')
    text(parts,x+20,y+34,title,20,'#172033',600)
    for i,line in enumerate(lines):text(parts,x+20,y+64+i*25,line,16,'#596579')
def arrow(parts,points,label='',lx=0,ly=0):
    parts.append(f'<polyline points="{points}" fill="none" stroke="#8e83b2" stroke-width="2" marker-end="url(#arrow)"/>')
    if label:text(parts,lx,ly,label,15,'#6554C0')
def finish(parts,path):
    path.write_text(''.join(parts)+ '</g></svg>',encoding='utf-8')

(A/'information-architecture.mmd').write_text('''flowchart TD
  ROOT[电梯困人事件处置] --> WORK[事件工作台]
  ROOT --> HISTORY[历史事件]
  WORK --> QUEUE[事件队列：全部 / 我的 / 待认领]
  QUEUE --> DETAIL[稳定事件工作区]
  DETAIL --> CONFIRM[事件确认：位置 / 来源 / 认领]
  DETAIL --> CONTACT[联系记录：联系人 / 反馈 / 接单]
  DETAIL --> PROGRESS[进展跟踪：到场 / 人员结果 / 交接]
  DETAIL --> VERIFY[结果核验：依据 / 接管 / 关闭]
  DETAIL --> TIMELINE[时间线：历史事实 / 追加更正]
  CONFIRM --> AUX[折叠辅助：示意地图 / 设备资料]
  HISTORY --> SEARCH[按关键词与状态查找]
  SEARCH --> TIMELINE
''',encoding='utf-8')
p=start(1480,940,'RadiLoop 信息架构')
text(p,60,60,'RADI LOOP / INFORMATION ARCHITECTURE',16,'#6554C0',600)
text(p,60,112,'两个入口，一个稳定的事件工作区',36,'#172033',600)
text(p,60,152,'先找任务，再处理事件；辅助资料按需出现。',20,'#596579')
box(p,60,205,860,100,'事件工作台',['待认领、本人处理中、超时待跟进 · 队列筛选与搜索'],'#efecfb','#cfc5ef')
box(p,1000,205,420,100,'历史事件',['关键词与状态查询 · 保留原事件记录'])
arrow(p,'490,305 490,355')
box(p,60,355,860,110,'事件详情 / 持续保留上下文',['位置 · 当前状态 · 责任人 · 等待时长 · 最新反馈 · 下一步'])
arrow(p,'1210,305 1210,355')
box(p,1000,355,420,110,'事件时间线',['告警、联系、接单、到场、结果与更正'])
for x,title,lines in [(60,'01 事件确认',['来源与位置','认领并开始协调']),(280,'02 联系记录',['外部渠道联系','记录真实接单']),(500,'03 进展跟踪',['到场与人员结果','超时跟进与交接']),(720,'04 结果核验',['核实依据与接管','确认关闭并归档'])]:
    arrow(p,f'{x+100},465 {x+100},515')
    box(p,x,515,200,145,title,lines)
arrow(p,'920,587 1210,587 1210,465','同一事件留痕',974,569)
box(p,60,720,640,135,'折叠辅助信息',['示意地图 / 设备基础资料 / 既有联系人','不占据默认主工作区，不阻断文字处置'])
box(p,740,720,680,135,'本轮不扩建',['3D与实时导航 / 预测评分 / 独立救援端','完整资产维保 / 数据分析 / 配置管理平台'])
text(p,60,910,'设计成果导航与演示面板仅用于本地原型，不属于生产业务模块。',16,'#596579')
finish(p,A/'information-architecture.svg')

(A/'user-flow.mmd').write_text('''flowchart TD
  A[收到告警 / 打开事件] --> B{是否已有责任人}
  B -- 他人负责 --> READ[只读查看 / 联系责任人]
  B -- 无人负责 --> C[认领并核实来源与位置]
  B -- 本人负责 --> D[联系处置人员]
  C --> D
  D --> E{对方明确接单}
  E -- 未接听或拒接 --> RETRY[记录原因 / 再联系或改派升级]
  RETRY --> D
  E -- 是 --> F[保存接单来源与实际时间]
  F --> G[记录到场 / 人员处置结果]
  G --> H{核实依据与接管是否完整}
  H -- 否 --> MORE[补充核实 / 保持未结 / 交接]
  MORE --> G
  H -- 是 --> I[核验确认关闭]
  I --> J[结果摘要 / 历史时间线]
  J --> CORRECT[追加更正 / 保留原记录]
  C --> FALSE[核实无困人：来源与理由必填]
  FALSE --> J
  G --> HAND[发起交接：原责任人继续负责]
  HAND -- 接收人确认 --> OWNER[转移责任并留痕]
  HAND -- 撤回 --> G
  EDIT[编辑表单后离开] --> CHOICE{处理未保存修改}
  CHOICE -- 继续编辑 --> EDIT
  CHOICE -- 保存草稿或放弃 --> TARGET[返回或切换目标视图]
  SAVE[提交业务记录] --> WAIT[提交中：锁定表单 / 防重复]
  WAIT --> RESULT{提交结果}
  RESULT -- 成功 --> NEXT[保存记录 / 进入对应下一步]
  RESULT -- 失败 --> KEEP[保留输入 / 恢复后重试]
  KEEP --> SAVE
  RESULT -- 未知 --> QUERY[查询结果 / 禁止重发]
  QUERY --> NEXT
''',encoding='utf-8')
p=start(1600,1920,'RadiLoop 主流程与异常分支')
text(p,60,60,'RADI LOOP / USER FLOW',16,'#6554C0',600)
text(p,60,112,'每一步，都有依据和退路',36,'#172033',600)
text(p,60,151,'业务状态由真实反馈推进；提交状态、草稿和外部联系结果分别表达。',20,'#596579')
nodes=[('01 打开事件','队列选择 / 查看位置、来源与责任人'),('02 确认并认领','记录责任人 / 不把查看视为接手'),('03 联系处置人员','既有渠道联系 / 对方明确接受任务'),('04 保存接单反馈','反馈人、渠道与实际时间完整'),('05 到场与人员结果','分别记录已发生节点 / 不随时间推进'),('06 核验关闭','人员结果明确 / 未结事项已落实接管'),('07 归档与追溯','结果摘要 / 历史时间线 / 追加更正')]
for i,(t,d) in enumerate(nodes):
    y=220+i*150;box(p,470,y,660,100,t,[d], '#efecfb' if i==5 else '#fff','#cfc5ef' if i==5 else '#e4e7ee')
    if i<6:arrow(p,f'800,{y+100} 800,{y+150}')
box(p,60,220,330,115,'他人已负责',['只读查看，避免重复处理','与当前责任人协调'],'#fff6df')
arrow(p,'470,265 390,265','已有他人认领',390,245)
box(p,1190,370,350,115,'核实无困人',['核实来源 + 具体依据','原始告警保留'],'#fff6df')
arrow(p,'1130,420 1190,420')
arrow(p,'1540,430 1570,430 1570,1170 1130,1170','核实后归档',1390,1150)
box(p,60,520,330,115,'未接听 / 拒接',['保留联系记录','再次联系、改派或升级'],'#fff6df')
arrow(p,'470,570 390,570')
arrow(p,'220,635 220,690 440,690 440,600 470,600','重试',275,680)
box(p,1190,820,350,135,'交接 / 等待反馈',['确认前原责任人继续负责','接收人确认才转移责任','未确认允许撤回'],'#fff6df')
arrow(p,'1130,870 1190,870')
box(p,60,970,330,115,'证据或接管不完整',['保留未结，继续核实','不能显示救援成功'],'#fff0f1')
arrow(p,'470,1020 390,1020')
arrow(p,'220,970 220,870 470,870','补充后再核验',245,853)
text(p,60,1300,'所有提交与离开操作，共用以下交互规则',26,'#172033',600)
box(p,60,1350,460,140,'离开有修改的表单',['继续编辑 / 放弃修改 / 保存草稿','草稿按事件与表单隔离','保存草稿不会推进业务状态'])
box(p,570,1350,460,140,'提交中 / 失败',['提交中锁定表单，禁止重复提交','失败保留输入，不生成成功记录','恢复后重试，返回当前表单'])
box(p,1080,1350,460,140,'提交结果未知',['查询结果，确认前禁止重发','确认成功后只生成一次记录','刷新前提示在途操作尚未完成'])
box(p,60,1550,1480,170,'关闭之后，事实仍然可追溯',['核验关闭 → 结果摘要 → 查看时间线 / 返回工作台 / 查询历史','已提交记录不直接删除或覆盖；更正以追加说明留痕。','人员处置结束不代表设备恢复运行；设备未结事项必须有接管依据。'],'#efecfb','#cfc5ef')
text(p,60,1800,'设计边界',20,'#6554C0',600)
text(p,60,1840,'PC值班工作流 · 外部联系人工录入 · 固定模拟数据 · 非生产权限、同步或救援服务',18,'#596579')
finish(p,A/'user-flow.svg')

stages=[('01','发现','先找到需要处理的事件','P01-事件工作台.png','筛选待办，打开当前事件','输出：明确的待办事件'),('02','认领','核实信息，承担协调责任','P02-事件确认.png','核实来源，认领协调任务','输出：唯一协调责任人'),('03','联系','区分联系尝试与明确接单','P03-联系记录.png','联系处置人员，记录反馈','输出：可核验接单记录'),('04','跟踪','依据现场反馈推进状态','P04-进展跟踪.png','核实到场，记录人员结果','输出：有来源的处置进展'),('05','核验','结果与后续接管都要完整','P05-结果核验.png','确认结果，落实后续接管','输出：满足条件的关闭记录'),('06','归档','让每次处置都可追溯','P06-关闭结果.png','查阅时间线，追加更正说明','输出：完整事件记录')]
p=start(2480,1540,'RadiLoop 从告警到闭环：六阶段流程总览')
text(p,70,65,'PRODUCT DESIGN / STAGE 03',18,'#6554C0',600)
text(p,70,134,'从告警到闭环，每一步都有下一步',48,'#172033',600)
text(p,70,182,'面向物业中控值班人员的电梯困人事件处置工作台',24,'#596579')
box(p,1800,62,610,134,'1类用户 · 1个场景 · 1条主流程',['4个功能模块 / 7个核心视图','紫色品牌延续，业务逻辑重新组织'],'#efecfb','#d7ccef')
for i,(num,title,sub,file,action,result) in enumerate(stages):
    x=70+i*395
    p.append(f'<circle cx="{x+28}" cy="272" r="28" fill="#e8e2f8"/>')
    text(p,x+12,280,num,21,'#6554C0',600)
    text(p,x,346,title,30,'#172033',600)
    text(p,x,382,sub,17,'#596579')
    if i<5:arrow(p,f'{x+95},272 {x+345},272')
    p.append(f'<rect x="{x}" y="414" width="360" height="710" rx="16" fill="white" stroke="#e1e4ec"/>')
    img=Image.open(A/file)
    # Crop the actual browser capture to its event work area, preserving all rendered content.
    img=img.crop((234,323,524,min(998,img.height))) if i==0 else img.crop((544,323,min(1410,img.width),img.height-65))
    thumb=A/f'overview-detail-{num}.png';img.save(thumb)
    data=base64.b64encode(thumb.read_bytes()).decode()
    p.append(f'<image x="{x+12}" y="434" width="336" height="460" preserveAspectRatio="xMidYMin meet" href="data:image/png;base64,{data}"/>')
    p.append(f'<line x1="{x+20}" y1="926" x2="{x+340}" y2="926" stroke="#e4e7ee"/>')
    text(p,x+20,965,'产品反馈',16,'#6554C0',600)
    responses=[['当前任务清晰排列','无告警与无数据分别说明'],['责任人立即可见','已由他人接手时提示只读'],['未接听仍保留协调中','明确接单后才进入下一步'],['每个节点都有来源和时间','超时提醒，不自动推进状态'],['缺项就地提示并保留输入','核验完整才允许关闭'],['人员与设备状态分别展示','后续事项明确有人接管']]
    for j,line in enumerate(responses[i]):text(p,x+20,1002+j*30,line,17,'#596579')
    text(p,x,1170,'用户动作',15,'#6554C0',600)
    text(p,x,1202,action,16,'#172033')
    text(p,x,1244,result,16,'#596579')
box(p,70,1300,740,150,'失败，也有明确的下一步',['未接听 / 拒接 → 记录原因，再联系或改派','保存失败 → 保留输入；结果未知 → 查询后再推进'])
box(p,850,1300,740,150,'返回，不丢上下文',['继续编辑 / 放弃 / 保存草稿后离开','按事件隔离草稿；刷新恢复已保存记录'])
box(p,1630,1300,780,150,'关闭，必须有依据',['人员结果明确；设备未结事项有人接管','关闭不代表设备复梯；所有更正追加留痕'])
text(p,70,1500,'RADI LOOP   /   实际原型截图 · 演示数据 · 完整分支见 user-flow.svg',16,'#596579')
finish(p,A/'overview.svg')
print('SVG diagrams, Mermaid sources and overview SVG generated.')

# Local screenshot gallery, independent from the interactive prototype.
cards=[]
for prefix,label in [('P','七个核心视图'),('S','真实交互状态'),('R-','响应式验证')]:
    cards.append(f'<h2>{label}</h2><div class="grid">')
    for file in sorted(A.glob(prefix+'*.png')):
        cards.append(f'<a class="card" href="{escape(file.name)}" target="_blank"><img src="{escape(file.name)}" loading="lazy" alt="{escape(file.stem)}"><h3>{escape(file.stem)}</h3><p>查看完整截图 ↗</p></a>')
    cards.append('</div>')
gallery='<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RadiLoop 页面与状态图集</title><style>body{margin:0;padding:40px;background:#f6f7fb;color:#172033;font:14px/1.6 Microsoft YaHei,sans-serif}main{max-width:1500px;margin:auto}h1{font-size:32px}h2{margin-top:40px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:20px}.card{color:inherit;text-decoration:none;border:1px solid #e4e7ee;border-radius:12px;background:white;overflow:hidden}.card img{width:100%;height:280px;object-fit:cover;object-position:top;border-bottom:1px solid #e4e7ee}.card h3,.card p{margin:14px 18px}.card p{color:#6554c0}a{color:#6554c0}</style><main><a href="../index.html">← 返回交互原型</a><h1>页面与真实交互状态</h1><p>Microsoft Edge 实际渲染 · 演示数据 · 点击卡片查看原尺寸截图</p>'+''.join(cards)+'</main></html>'
(A/'gallery.html').write_text(gallery,encoding='utf-8')
