import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const asset = file => readFile(new URL('../assets/'+file, import.meta.url));
const rig = JSON.parse(await asset('body-rig.json'));
const apply = (m,[x,y]) => [m[0]*x+m[2]*y+m[4], m[1]*x+m[3]*y+m[5]];
const distance = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]);

test('atlas rectangles are disjoint and skin weights address valid geometry', async () => {
  const png = await asset('body-atlas.png');
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  const occupied = [];
  for (const layer of rig.layers) {
    const [x,y,w,h] = layer.atlas;
    assert.ok(x>=0 && y>=0 && x+w<=width && y+h<=height);
    assert.equal(layer.vertices.length % layer.cols,0);
    for (const [a,b,c,d] of occupied) assert.ok(x+w<=a || a+c<=x || y+h<=b || b+d<=y);
    occupied.push(layer.atlas);
    for(const [vx,vy,a,b,weight] of layer.vertices) {
      assert.ok(Number.isFinite(vx+vy) && rig.bones[a] && rig.bones[b] && weight>=0 && weight<=1);
    }
  }
  assert.equal(rig.layers.length,7);
});

test('all twenty-four clips maintain FK joint attachments and a planted foot bone', () => {
  assert.equal(Object.keys(rig.clips).length,24);
  for (const clip of Object.values(rig.clips)) for (const frame of clip.frames) {
    assert.deepEqual(frame[0],[1,0,0,1,0,0]);
    assert.equal(frame.length,rig.bones.length);
    for(let i=2;i<rig.bones.length;i++) {
      const {parent,pivot}=rig.bones[i];
      assert.ok(distance(apply(frame[i],pivot),apply(frame[parent],pivot))<0.025,rig.bones[i].name);
    }
  }
  const body=rig.layers.find(l=>l.name==='body');
  assert.ok(body.vertices.filter(v=>v[1]>=1000).every(v=>v[3]===0 && v[4]===1));
});

test('the cheer raises both hands, with independently posed wrists, wings and tail tip', () => {
  const reference=rig.clips['awake-idle'].frames[0],cheer=rig.clips['awake-completed'].frames[0];
  for(const [index,p] of [[5,[445,842]],[8,[810,842]]]) {
    assert.ok(apply(cheer[index],p)[1] < apply(reference[index],p)[1]-65);
    assert.ok(distance(apply(cheer[index],p),apply(cheer[1],p))>95);
  }
  for(const id of [5,8,9,10,12]) {
    const changes=rig.clips['awake-idle'].frames.map(frame=>{
      const m=frame[id],p=frame[rig.bones[id].parent];
      return Math.atan2(m[1],m[0])-Math.atan2(p[1],p[0]);
    });
    assert.ok(Math.max(...changes)-Math.min(...changes)>.045);
  }
});
