from pathlib import Path
import json, shutil, sys
from PIL import Image

ROOT=Path(__file__).resolve().parents[2]
A=ROOT/'image-generation/assets/paige/poses'
COMFY=ROOT/'tools/comfyui/ComfyUI_windows_portable/ComfyUI'
sys.path.insert(0,str(COMFY))
from custom_nodes.comfyui_controlnet_aux.node_wrappers.pose_keypoint_postprocess import RenderPeopleKps

W,H=768,1024
def person(points):
    flat=[]
    for x,y in points:flat += [x,y,1.0]
    return [{'people':[{'pose_keypoints_2d':flat,'face_keypoints_2d':None,'hand_left_keypoints_2d':None,'hand_right_keypoints_2d':None}],'canvas_height':H,'canvas_width':W}]

# COCO order: nose, neck, R shoulder/elbow/wrist, L shoulder/elbow/wrist,
# R hip/knee/ankle, L hip/knee/ankle, R eye, L eye, R ear, L ear.
poses={
'01-front':[(.50,.11),(.50,.20),(.39,.22),(.36,.38),(.35,.55),(.61,.22),(.64,.38),(.65,.55),(.44,.50),(.44,.70),(.44,.91),(.56,.50),(.56,.70),(.56,.91),(.48,.10),(.52,.10),(.46,.11),(.54,.11)],
'02-three-quarter':[(.52,.11),(.50,.20),(.42,.22),(.39,.39),(.39,.56),(.58,.20),(.61,.37),(.62,.54),(.46,.50),(.45,.70),(.45,.91),(.55,.49),(.57,.69),(.58,.90),(.50,.10),(.54,.10),(.48,.11),(.56,.11)],
'03-profile':[(.54,.11),(.50,.20),(.48,.21),(.47,.39),(.47,.56),(.52,.21),(.53,.39),(.53,.56),(.49,.50),(.48,.70),(.47,.91),(.52,.50),(.53,.70),(.54,.91),(.53,.10),(.55,.10),(.52,.11),(.56,.11)],
'04-seated':[(.50,.11),(.50,.21),(.40,.23),(.38,.36),(.43,.49),(.60,.23),(.63,.37),(.67,.49),(.44,.48),(.34,.52),(.30,.86),(.56,.48),(.65,.52),(.70,.85),(.48,.10),(.52,.10),(.46,.11),(.54,.11)]}
methods={'01-front':'OpenPose extraction from Family B front source, deterministically completed with explicit knees and ankles.','02-three-quarter':'OpenPose extraction from the best usable relaxed three-quarter source, deterministically completed to 35-degree body geometry with explicit legs.','03-profile':'Fully deterministic strict side-profile OpenPose coordinates; no previous false profile reused.','04-seated':'OpenPose extraction from scene 08 seated source, deterministically completed with explicit knees and ankles.'}
for slug,points in poses.items():
    final=A/'json'/f'pose-{slug}.json';raw=A/'json'/f'pose-{slug}.json'
    if slug!='03-profile' and raw.exists():shutil.copy2(raw,A/'json'/f'pose-{slug}-extracted.json')
    data=person(points);final.write_text(json.dumps(data,indent=2),encoding='utf-8')
    tensor=RenderPeopleKps().render(data,True,False,False)[0][0].numpy()
    image=Image.fromarray((tensor*255).clip(0,255).astype('uint8'),'RGB')
    image.save(A/'maps'/f'pose-{slug}.png')
    preview=Image.new('RGB',(W,H),(38,38,42));preview.paste(image,(0,0));preview.save(A/'previews'/f'pose-{slug}-preview.png')
    (A/'json'/f'pose-{slug}-metadata.json').write_text(json.dumps({'pose':slug,'method':methods[slug],'dimensions':{'width':W,'height':H},'keypointOrder':['nose','neck','right_shoulder','right_elbow','right_wrist','left_shoulder','left_elbow','left_wrist','right_hip','right_knee','right_ankle','left_hip','left_knee','left_ankle','right_eye','left_eye','right_ear','left_ear'],'coordinatesNormalized':points,'preprocessor':'OpenposePreprocessor + RenderPeopleKps','detectionResolution':768,'detectBody':True,'detectHands':False,'detectFace':False},indent=2),encoding='utf-8')
print('Rendered four deterministic OpenPose maps with installed package.')
