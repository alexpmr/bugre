import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Box3, BufferGeometry, DoubleSide, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { CATALOG, CIRCUITS, DEFAULTS, FIELDS, LINK_BASE, PRESETS, TURNS, fromLink, sanitize, slug, summary, toLink, wired } from '../js/catalog.js';
import { VIEWNAMES } from './views.js';
import { Car } from '../js/car/index.js';
import { bubble, ARCH, HEAD, NOSE, WHEEL, contour, deckY } from '../js/car/body.js';
import { steeringWheel, tyreSize } from '../js/car/parts.js';
import { FLOOR_SIZE } from '../js/car/textures.js';
import { solve } from '../js/flow.js';
import { Wind, distance, dragCoefficient, dragForce, frontal, sampler, smoke, trace, tunnel, voxels } from '../js/wind.js';

test('toda opção padrão existe no catálogo', () => {
  assert.deepEqual(Object.keys(DEFAULTS).sort(), FIELDS.map(f => f.id).sort());
  assert.deepEqual(sanitize(DEFAULTS), DEFAULTS);
});
test('configuração inválida volta ao padrão', () => {
  for (const bad of [null, 'x', 7, [], { wheel: 'nao-existe', paint: 'red;', plate: 5 }]) assert.deepEqual(sanitize(bad), DEFAULTS);
  assert.equal(sanitize({ paint: '#ABCDEF' }).paint, '#ABCDEF');
  assert.equal(sanitize({ plate: 'ab<1>c 23456' }).plate, 'AB1C 23');
});
test('os pontos de partida só usam opções válidas', () => { for (const p of PRESETS) assert.deepEqual(sanitize({ ...DEFAULTS, ...p.set }), { ...DEFAULTS, ...p.set }); });
test('a ficha marca o que mudou', () => { const s = summary({ ...DEFAULTS, wheel: 'fuchs' }); assert.match(s, /Modelo: 5 pétalas \*/); assert.equal(s.split(' *').length, 2); });
test('cada seção aponta para uma câmera que existe', () => { for (const c of CATALOG) assert.ok(VIEWNAMES().includes(c.view), c.view); for (const f of FIELDS) if (f.see) assert.ok(VIEWNAMES().includes(f.see), f.see); });

test('todas as opções geram geometria finita e dentro do tamanho do carro', () => {
  const car = new Car();
  const check = label => {
    car.traverse(o => { if (o.geometry) for (const v of o.geometry.attributes.position.array) assert.ok(Number.isFinite(v), label); });
    const b = new Box3().setFromObject(car);
    assert.ok(b.min.y > -.03 && b.max.x < 2.25 && b.min.x > -2.2 && b.max.z < 1.0 && b.min.z > -1.0, `${label}: ${JSON.stringify(b)}`);
  };
  car.apply(DEFAULTS); check('padrão');
  for (const f of FIELDS.filter(f => f.type === 'pick')) for (const o of f.options) { car.apply({ ...DEFAULTS, [f.id]: o.v }); check(`${f.id}=${o.v}`); }
  for (const f of FIELDS.filter(f => f.type === 'range')) for (const v of [f.min, f.max]) { car.apply({ ...DEFAULTS, [f.id]: String(v) }); check(`${f.id}=${v}`); }
});
test('bolha do farol: opcional, fecha o rebaixo por cima de qualquer farol, sem encostar nele, e muda o túnel de vento', () => {
  const crest = x => HEAD.z + Array.from({ length: 26 }, (_, i) => .03 + i * .004).reduce((a, b) => deckY(x, HEAD.z + b) > deckY(x, HEAD.z + a) ? b : a);
  assert.equal(DEFAULTS.cover, 'sem'); const car = new Car(), ray = new Raycaster(), v = new Vector3(), down = new Vector3(0, -1, 0); car.apply(DEFAULTS); const before = voxels(car, tunnel(.05)), { body } = car.slots; assert.equal(car.slots.cover.g.children.length, 0);
  for (const head of ['led', 'classico', 'amarelo', 'projetor', 'grade']) {
    car.apply({ ...DEFAULTS, cover: 'cromado', head }); car.updateMatrixWorld(true); const [glass, trim] = car.slots.cover.g.children; assert.ok(glass.material.transparent); assert.equal(trim.material, car.M.chrome); let n = 0;
    car.slots.head.g.children[0].traverse(o => { if (!o.isMesh || o.isInstancedMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i += 5) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); if (v.y < .5) continue; ray.set(new Vector3(v.x, 2, v.z), down); const h = ray.intersectObject(glass)[0]; if (h) { n++; assert.ok(h.point.y > v.y - .001, head + ' ' + v.toArray()); } } }); assert.ok(n > 50); n = 0;
    for (const k of [1, -1]) for (let f = -.03; f < .36; f += .01) for (let d = -.18; d < .13; d += .01) { const x = HEAD.x + f, z = HEAD.z + d, full = deckY(x, z, true); if (full - deckY(x, z) < .006 || z > crest(x) - .005) continue; /* da crista do para-lama para fora não é mais rebaixo */ n++; ray.set(new Vector3(x, 2, k * z), down); const h = ray.intersectObjects(car.slots.cover.g.children.filter(o => o.material.transparent))[0]; assert.ok(h, `${head}: rebaixo aberto em ${f.toFixed(2)} ${d.toFixed(2)}`); assert.ok(h.point.y - full < (head === 'grade' ? .030 : .010), 'segue a linha da carroceria'); } assert.ok(n > 500);
  }
  const trims = car.slots.cover.g.children.filter(o => o.material === car.M.chrome), paint = []; car.slots.body.g.traverse(o => { if (o.isMesh && o.material === car.M.paint) paint.push(o); });
  for (const [i, [x, , z]] of bubble(96).rim.entries()) for (const k of [1, -1]) { ray.set(new Vector3(x, 2, k * z), down); const a = ray.intersectObjects(trims)[0], b = ray.intersectObjects(paint)[0]; assert.ok(a && (!b || a.distance < b.distance - .002), `friso enterrado no ponto ${i}: ${a && b && b.distance - a.distance}`); }
  assert.equal(car.slots.body, body, 'a carroceria não é refeita'); assert.notDeepEqual(voxels(car, tunnel(.05)), before);
  car.apply({ ...DEFAULTS, cover: 'preto' }); assert.equal(car.slots.cover.g.children[1].material, car.M.rubber); const b = new Box3().setFromObject(car.slots.cover.g); assert.ok(b.max.z < .78 && b.max.x < 1.9 && Math.abs(b.max.z + b.min.z) < 1e-6);
});
test('chapa em volta do farol: a malha acompanha a forma, sem serrilhado na borda do rebaixo', () => {
  const car = new Car(), ray = new Raycaster(), down = new Vector3(0, -1, 0), e = []; car.apply(DEFAULTS); car.updateMatrixWorld(true); const skin = []; car.slots.body.g.traverse(o => { if (o.isMesh && o.material === car.M.paint) skin.push(o); });
  for (const k of [1, -1]) for (let f = -.025; f < 0; f += .0031) for (let d = -.13; d < .1; d += .0037) { const x = HEAD.x + f, z = HEAD.z + d, y = deckY(x, z); ray.set(new Vector3(x, 2, k * z), down); const h = ray.intersectObjects(skin)[0]; if (h && y > HEAD.y + .04) e.push(Math.abs(h.point.y - y)); }
  e.sort((a, b) => a - b); assert.ok(e.length > 600, String(e.length)); assert.ok(e.at(-1) < .001, 'maior desvio ' + e.at(-1));
});
test('banco: concha por padrão, cabe na cabine, e formato, forro, costura e linha mudam só o banco', () => {
  const car = new Car(), box = () => (car.updateMatrixWorld(true), new Box3().setFromObject(car.slots.seats.g)); car.apply(DEFAULTS); assert.equal(DEFAULTS.seatKind, 'concha'); const { body, dash } = car.slots, M = car.M;
  for (const seatKind of ['concha', 'encosto']) for (const seatSew of ['deitados', 'empe', 'losango', 'liso']) {
    car.apply({ ...DEFAULTS, seatKind, seatSew }); const b = box(), at = seatKind + ' ' + seatSew; assert.ok(b.max.z < .62 && Math.abs(b.max.z + b.min.z) < 1e-6 && b.min.y > .28 && b.max.y < 1.13 && b.max.x < .27, at);
    let pad = 0; car.slots.seats.g.traverse(o => { if (o.material === M.seatIn) pad++; }); assert.ok(pad >= 2, at + ' tem forro próprio');
  }
  car.apply({ ...DEFAULTS, seat: '#8f1f26' }); assert.equal(M.seatIn.color.getHexString(), '8f1f26', 'miolo igual ao banco'); const { seats } = car.slots;
  car.apply({ ...DEFAULTS, seatIn: '#d8cdb8', seatMat: 'veludo', seatThread: '#c4161d' }); assert.equal(M.seatIn.color.getHexString(), 'd8cdb8'); assert.equal(M.seat.color.getHexString(), '26282a'); assert.equal(M.thread.color.getHexString(), 'c4161d'); assert.equal(M.seatIn.roughness, 1);
  assert.equal(car.slots.seats, seats, 'cor e material não refazem a peça'); assert.equal(car.slots.body, body); assert.equal(car.slots.dash, dash);
});
test('trocar uma peça não refaz as outras', () => {
  const car = new Car(); car.apply(DEFAULTS); const { body, head, wheels } = car.slots;
  car.apply({ ...DEFAULTS, wheel: 'fuchs' }); assert.equal(car.slots.body, body); assert.equal(car.slots.head, head); assert.notEqual(car.slots.wheels, wheels);
});
test('rebaixar desce a carroceria e não as rodas', () => {
  const car = new Car(), y = s => (car.updateMatrixWorld(true), new Box3().setFromObject(car.slots[s].g).min.y); car.apply(DEFAULTS); const [b, w] = [y('body'), y('wheels')];
  car.apply({ ...DEFAULTS, dropF: '13', dropR: '13' }); assert.ok(Math.abs(b - y('body') - .13) < 1e-6); assert.equal(y('wheels'), w); for (const n of Object.keys(car.slots)) assert.ok(y(n) > .05 || n === 'wheels', `${n} perto do chão: ${y(n)}`);
});
test('rebaixar só a frente inclina a carroceria e mantém o eixo de trás', () => {
  const car = new Car(); car.apply({ ...DEFAULTS, dropF: '6' }); car.updateMatrixWorld(true);
  const y = x => new Vector3(x, 0, 0).applyMatrix4(car.shell.matrixWorld).y; assert.ok(Math.abs(y(WHEEL.front) + .06) < 1e-3); assert.ok(Math.abs(y(WHEEL.rear)) < 1e-3);
});
test('distância lateral move só o eixo escolhido, e a gaúcha já sai mais', () => {
  const car = new Car(), z = i => car.slots.wheels.g.children[i].position.z; car.apply(DEFAULTS); const [f, r, l] = [z(0), z(2), z(1)];
  car.apply({ ...DEFAULTS, trackF: '50' }); assert.ok(Math.abs(z(0) - f - .05) < 1e-9 && Math.abs(z(1) - l + .05) < 1e-9); assert.equal(z(2), r);
  car.apply({ ...DEFAULTS, trackF: '-20' }); assert.ok(Math.abs(z(0) - f + .02) < 1e-9);
  car.apply({ ...DEFAULTS, wheel: 'gaucha' }); assert.ok(Math.abs(z(0) - f - .025) < 1e-9);
});
test('controle deslizante aceita só valores do intervalo e lê o rebaixamento antigo', () => {
  assert.equal(sanitize({ dropF: '99' }).dropF, '13'); assert.equal(sanitize({ trackR: '-999' }).trackR, '-30'); assert.equal(sanitize({ trackR: '12' }).trackR, '10'); assert.equal(sanitize({ dropF: 'x' }).dropF, '0'); assert.equal(sanitize({ dropF: '' }).dropF, '0');
  const old = sanitize({ drop: '6' }); assert.equal(old.dropF + old.dropR, '66');
});
test('lanterna da Kombi é plana, com o âmbar para fora e a ré para o centro', () => {
  const car = new Car(); car.apply(DEFAULTS); car.updateMatrixWorld(true);
  car.slots.tail.g.children.forEach((t, i) => {
    const s = i ? -1 : 1, z = m => { const q = new Box3(); t.children.filter(o => o.material === m && !o.isInstancedMesh).forEach(o => q.union(new Box3().setFromObject(o))); return (q.min.z + q.max.z) / 2 * s; };
    assert.ok(z(car.M['rearAmber' + (i ? 'L' : 'R')]) > z(car.M.lampRed) && z(car.M.lampRed) > z(car.M.lampReverse));
    const local = new Box3(); t.children.forEach(o => { o.geometry.computeBoundingBox(); if (!o.isInstancedMesh) local.union(o.geometry.boundingBox.clone().translate(o.position)); }); assert.ok(local.max.z - local.min.z < .05, 'plana');
    const face = new Vector3(0, 0, 1).transformDirection(t.matrixWorld); assert.ok(face.x < -.95, `voltada para trás: ${face.x}`);
  });
});
test('farolete laranja é fixo, fica na quina e acompanha a curva', () => {
  assert.ok(!FIELDS.some(f => f.id === 'small')); assert.deepEqual(sanitize({ small: 'redondo' }), DEFAULTS);
  const car = new Car(); car.apply(DEFAULTS); const l = car.slots.small.g.children.filter(o => o.name === 'Farolete'); assert.equal(l.length, 2);
  const b = new Box3().setFromObject(l[0]); assert.ok(b.max.z > .65 && b.max.x - b.min.x > .06 && b.max.y < .40, JSON.stringify(b));
});
test('teto da capota é reto do para-brisa ao santantônio e a lona passa à frente do arco', () => {
  const car = new Car(); car.apply({ ...DEFAULTS, roof: 'completa' }); const g = car.slots.roof.g, e = g.children.filter(o => o.name === 'Borda do teto'); assert.equal(e.length, 2);
  for (const o of e) { const c = o.geometry.parameters.path, a = c.getPoint(0), b = c.getPoint(1); for (let t = 0; t <= 1; t += .1) { const p = c.getPoint(t), k = (p.x - a.x) / (b.x - a.x); assert.ok(Math.abs(a.y + (b.y - a.y) * k - p.y) < .002, `barriga em ${t}`); } }
  const cloth = new Box3().setFromObject(g), hoop = new Box3().setFromObject(car.slots.hoop.g); assert.ok(cloth.min.x < hoop.min.x);
});
test('para-lamas cobrem os pneus de fábrica', () => {
  const car = new Car(); car.apply(DEFAULTS); car.updateMatrixWorld(true);
  const w = car.slots.wheels.g, body = car.slots.body.g.children[0].geometry.attributes.position;
  for (const wx of [WHEEL.front, WHEEL.rear]) {
    let tyre = 0, arch = 0; const v = new Vector3();
    w.traverse(o => { if (o.material === car.M.tyre && !o.isInstancedMesh) { const b = new Box3().setFromObject(o); if (Math.abs((b.min.x + b.max.x) / 2 - wx) < .1) tyre = Math.max(tyre, b.max.z); } });
    for (let i = 0; i < body.count; i++) { v.fromBufferAttribute(body, i); if (Math.abs(Math.hypot(v.x - wx, v.y - .3) - .37) < .03 && v.y > .5) arch = Math.max(arch, v.z); }
    assert.ok(tyre > .7 && arch > tyre + (wx > 0 ? .02 : 0), `${wx}: pneu ${tyre}, para-lama ${arch}`);
  }
});
test('tampa traseira cai para os lados sem afundar', () => {
  for (const x of [-1.3, -1.5, -1.7, -1.85]) { let last = Infinity, slope = 0; for (let z = 0; z <= .72; z += .04) { const y = deckY(x, z); assert.ok(y <= last + 1e-3, `${x} ${z}`); if (z && z < .66) { assert.ok(last - y >= slope - 2e-3, `côncava em ${x} ${z}`); slope = last - y; } last = y; } }
});
test('ponteira muda de grossura sem mexer na carroceria', () => {
  const car = new Car(), w = () => { const b = new Box3().setFromObject(car.slots.exhaust.g.children[0]); return b.max.z - b.min.z; }; car.apply(DEFAULTS); const m = w(), body = car.slots.body;
  car.apply({ ...DEFAULTS, pipe: 'grossa', pipeFinish: 'cromado' }); assert.ok(w() > m); assert.equal(car.slots.body, body); assert.equal(car.slots.exhaust.g.children[0].material, car.M.chrome);
  car.apply({ ...DEFAULTS, pipe: 'fina' }); assert.ok(w() < m);
});
test('largura do pneu muda só o eixo escolhido', () => {
  const car = new Car(), width = i => { const b = new Box3().setFromObject(car.slots.wheels.g.children[i]); return b.max.z - b.min.z; }; car.apply(DEFAULTS); const [f, r] = [width(0), width(2)];
  car.apply({ ...DEFAULTS, tyreR: '255' }); assert.ok(Math.abs(width(0) - f) < 1e-6); assert.ok(Math.abs(width(2) - r - .06) < .002);
});
test('capota fecha a traseira e tem janela', () => {
  const car = new Car(); car.apply({ ...DEFAULTS, roof: 'completa' }); const g = car.slots.roof.g, w = g.children.find(o => o.name === 'Janela traseira');
  assert.ok(w.geometry.index.count > 300); const b = new Box3().setFromObject(g); assert.ok(b.min.y < .95 && b.min.x < -1.05 && b.max.z > .68);
});
test('sulco lateral existe dos dois lados e afunda para trás', () => {
  const car = new Car(); car.apply(DEFAULTS); car.updateMatrixWorld(true);
  const wall = (x, y, s) => { const h = new Raycaster(new Vector3(x, y, s * 2), new Vector3(0, 0, -s)).intersectObject(car.slots.body.g, true)[0]; return Math.abs(h.point.z); };
  const step = (x, s) => wall(x, .52, s) - wall(x, .43, s);
  for (const s of [1, -1]) { assert.ok(step(-.4, s) > .015, `${s}: ${step(-.4, s)}`); assert.ok(step(-.4, s) > step(.5, s)); }
});
test('suporte de bicicleta apoia no para-brisa e no santantônio, sem afundar na capota', () => {
  const box = (rack, roof) => { const car = new Car(); car.apply({ ...DEFAULTS, rack, roof }); return [new Box3().setFromObject(car.slots.rack.g), new Box3().setFromObject(car.slots.hoop.g)]; };
  assert.ok(box('sem', 'sem')[0].isEmpty());
  const [r, hoop] = box('suporte', 'sem'); assert.ok(r.min.y <= hoop.max.y && r.min.y > 1.15 && r.min.x < hoop.min.x + .6 && r.max.x > .33);
  assert.ok(box('bicicleta', 'completa')[0].max.y > 2);
});
test('partes de fibra não são opção', () => { for (const id of ['bumper', 'hoop', 'body']) assert.ok(!FIELDS.some(f => f.id === id)); });
test('entre-eixos segue a trena, 2,23 m, e a largura segue o escaneamento', () => {
  const car = new Car(); car.apply(DEFAULTS); const s = new Box3().setFromObject(car.slots.body.g);
  assert.ok(Math.abs(s.max.z - s.min.z - 1.62) < .14); // 1,62 m medidos, mais as abas dos para-lamas (a traseira mais para fora a pedido do dono)
  const x = car.slots.wheels.g.children.map(w => w.position.x); assert.ok(Math.abs(Math.max(...x) - Math.min(...x) - 2.23) < .001);
});
test('todos os arquivos do site saem com a mesma versão', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), js = new URL('../js/', import.meta.url);
  const files = readdirSync(js, { recursive: true }).map(f => 'js/' + f.replaceAll('\\', '/')).filter(f => f.endsWith('.js'));
  const v = html.match(/js\/app\.js\?v=(\d+)/)[1];
  for (const f of ['css/style.css', ...files]) assert.ok(html.includes(`${f}?v=${v}"`), f);
});

test('bancos têm costura, couro em escala real e peso que cabe no celular', () => {
  const car = new Car(); car.apply(DEFAULTS); let seams = 0, tris = 0;
  car.traverse(o => { if (!o.isMesh) return; if (o.name === 'Costura') seams++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); assert.ok(g.attributes.position.array.every(Number.isFinite), o.name || 'malha com número inválido'); });
  assert.ok(seams > 20, `só ${seams} costuras`); assert.ok(tris < 1.2e6, `${Math.round(tris)} triângulos`);
});

test('juntar peças por material mantém o tamanho e a orientação do carro', () => {
  const whole = joined => { const c = new Car({ joined }); c.apply({ ...DEFAULTS, roof: 'completa', wheel: 'gaucha' }); c.updateMatrixWorld(true); let n = 0, tris = 0, vol = 0, reach = 0; const a = new Vector3(), b = new Vector3(), d = new Vector3();
    c.traverse(o => { if (!o.isMesh || o.isInstancedMesh) return; n++; const { index, attributes: { position: p } } = o.geometry, len = index ? index.count : p.count; tris += len / 3;
      for (let i = 0; i < len; i += 3) { const [x, y, z] = [a, b, d].map((v, k) => v.fromBufferAttribute(p, index ? index.getX(i + k) : i + k).applyMatrix4(o.matrixWorld)); reach += (x.distanceTo(new Vector3(3, 2, 5)) + y.x * y.z) / 1e4; vol += x.dot(y.clone().cross(z)) * Math.sign(o.matrixWorld.determinant()) / 6; } });
    return { n, tris, vol, reach, box: new Box3().setFromObject(c) }; };
  const p = whole(false), q = whole(true);
  assert.equal(q.tris, p.tris); assert.ok(q.n < p.n / 3, `${p.n} -> ${q.n}`); assert.ok(Math.abs(p.vol - q.vol) < 1e-3, `${p.vol} ${q.vol}`);
  assert.ok(Math.abs(p.reach - q.reach) < .01, `peças fora do lugar: ${p.reach} ${q.reach}`);
  for (const k of ['min', 'max']) assert.ok(p.box[k].distanceTo(q.box[k]) < .002);
});

test('freio de mão aponta para a frente e cada volante monta sem erro', () => {
  const car = new Car(); car.apply(DEFAULTS); car.updateMatrixWorld(true); const grip = []; car.traverse(o => { if (o.material === car.M.grip) { const b = new Box3().setFromObject(o); if (Math.abs(b.min.z) < .03 && Math.abs(b.max.z) < .03) grip.push(b); } });
  const lever = grip.reduce((a, b) => a.union(b), new Box3()); assert.ok(lever.max.x > 0 && lever.min.x > -.13 && lever.max.x < .1, JSON.stringify(lever));
  const kinds = FIELDS.find(f => f.id === 'steering').options.map(o => o.v); assert.ok(kinds.length >= 6);
  const seen = new Set(kinds.map(steering => { car.apply({ ...DEFAULTS, steering }); let n = 0, s = 0; car.slots.dash.g.traverse(o => { if (o.isMesh) { n++; s += o.geometry.attributes.position.array.reduce((a, b) => a + Math.abs(b), 0); } }); assert.ok(Number.isFinite(s)); return n + ':' + s.toFixed(1); }));
  assert.ok(seen.size >= kinds.length - 1); // preto e vermelho só muda a cor
});
test('as duas placas continuam no carro montado para a tela', () => {
  const car = new Car({ joined: true }); car.apply(DEFAULTS); let n = 0;
  car.traverse(o => { if (o.isMesh && Array.isArray(o.material) && (o.material.includes(car.M.plate) || o.material.includes(car.M.plateLow))) n++; }); assert.equal(n, 2);
});
test('traseira redonda: topo em arco, cantos macios e saia mais estreita que o para-choque', () => {
  const car = new Car(); car.apply(DEFAULTS); car.updateMatrixWorld(true); let body; car.traverse(o => { if (o.name === 'Carroceria') body = o; });
  const wide = y => { const r = new Raycaster(new Vector3(-1.72, y, 2), new Vector3(0, 0, -1)); return r.intersectObject(body)[0]?.point.z; };
  assert.ok(wide(.56) - wide(.76) > .015, 'fecha para cima'); assert.ok(wide(.5) - wide(.37) > .01, `fecha para baixo: ${wide(.5)} ${wide(.37)}`);
  assert.ok(deckY(-1.88, 0) - deckY(-1.88, .64) > .02 && deckY(-1.88, 0) - deckY(-1.88, .64) < .055, 'topo quase reto, caindo pouco para os lados'); assert.ok(deckY(-1.88, 0) - deckY(-1.88, .3) < .025, 'quase reto no meio');
  let lid; car.traverse(o => { if (o.name === 'Junta da tampa') lid = new Box3().setFromObject(o); });
  assert.ok(lid.max.z > .44, 'junta da tampa'); assert.ok(lid.min.x > new Box3().setFromObject(body).min.x - .004, 'a tampa não passa da carroceria');
});
test('alturas da traseira como no escaneamento: faixa preta estreita e baixa, painel alto e placa dentro da saia', () => {
  const car = new Car(); car.apply(DEFAULTS); car.updateMatrixWorld(true); const box = o => new Box3().setFromObject(o), bar = box(car.slots.bumpers.g.children[1]), near = (v, want, tol, name) => assert.ok(Math.abs(v - want) < tol, `${name}: ${v.toFixed(3)}`);
  near(bar.max.y, .523, .006, 'topo da faixa preta'); near(bar.min.y, .465, .006, 'base da faixa preta'); let seam; car.traverse(o => { if (o.name === 'Junta da tampa') seam = box(o); });
  near(seam.min.y - bar.max.y, .25, .02, 'da tampa à faixa'); const skin = []; car.slots.body.g.traverse(o => { if (o.isMesh && o.material === car.M.paint) skin.push(o); }); const hit = (y, z) => new Raycaster(new Vector3(-3, y, z), new Vector3(1, 0, 0), 0, 1.3).intersectObjects(skin)[0];
  const plate = box(car.slots.plates.g.children[1]); for (const z of [-.19, .02, .19]) for (const y of [plate.min.y + .006, plate.max.y - .004]) { const h = hit(y, z); assert.ok(h, 'a placa fica sobre a saia'); assert.ok(h.point.x > plate.min.x, 'placa na frente da fibra'); }
  for (const [z, y] of [[.3, .28], [.6, .36]]) { assert.ok(hit(y + .02, z), `saia até ${y} em ${z}`); assert.ok(!hit(y - .03, z), `saia acaba em ${y} em ${z}`); } const tip = box(car.slots.exhaust.g); near((tip.max.y + tip.min.y) / 2, .298, .01, 'escapamento');
});
test('para-lama traseiro sai sobre o pneu original', () => {
  const car = new Car(); car.apply(DEFAULTS); car.updateMatrixWorld(true); let body, tyre = 0; car.traverse(o => { if (o.name === 'Carroceria') body = o; if (o.isMesh && o.material === car.M.tyre) { const b = new Box3().setFromObject(o); if (b.max.x < 0) tyre = Math.max(tyre, b.max.z); } });
  const z = new Raycaster(new Vector3(-1.09, .66, 2), new Vector3(0, 0, -1)).intersectObject(body)[0].point.z; assert.ok(z > tyre - .012, `${z} ${tyre}`);
});
test('vista de cima, a lateral segue quase reta do para-lama até a quina, sem reentrância', () => {
  const lines = [.48, .52, .56, .6, .64, .68, .72, .76].map(y => contour(y, 0, o => o.x < -1.15 && o.x > -1.79, .02));
  const at = x => Math.max(...lines.map(([h, p]) => { const i = h.findIndex(o => o.x <= x), a = p(h[i - 1], 1), b = p(h[i], 1); return a[2] + (b[2] - a[2]) * (x - a[0]) / (b[0] - a[0]); }));
  const a = at(-1.2), b = at(-1.76); let last = Infinity; assert.ok(a > .83, `para-lama pouco saliente: ${a}`);
  for (let x = -1.2; x > -1.76; x -= .04) { const z = at(x); assert.ok(z <= last + 5e-4, `volta a abrir em ${x.toFixed(2)}`); last = z; assert.ok(z > a + (b - a) * (-1.2 - x) / .56 - .020, `afunda em ${x.toFixed(2)}: ${z}`); }
});
test('quina traseira: aresta de cima corre sem afundar e a lateral é abaulada para fora, sem vale', () => {
  let drop = 0; for (let x = -1.15; x > -1.9; x -= .05) { const d = deckY(x, .66) - deckY(x - .05, .66); assert.ok(d > 0 && d >= drop - .0025, `afunda em ${x.toFixed(2)}`); drop = d; }
  for (const x of [-1.4, -1.5, -1.6, -1.7]) { const at = y => { const [h, p] = contour(y, 0, o => o.x < -1.1 && o.x > -1.8, .012); return p(h.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a), 1)[2]; };
    for (let y = .58; y < .73; y += .02) assert.ok(at(y) >= (at(y - .04) + at(y + .04)) / 2 - .0035, `vale em x ${x}, y ${y.toFixed(2)}`); }
});
test('tamanho da frente segue o escaneamento: bico, farol e capô em relação à roda', () => {
  assert.ok(NOSE - WHEEL.front > .76 && NOSE - WHEEL.front < .83); assert.ok(HEAD.x - WHEEL.front > .38 && HEAD.x - WHEEL.front < .50);
  const top = x => deckY(x, HEAD.z) - deckY(x, .38); assert.ok(top(1.5) > .04, 'crista do farol acima do capô'); assert.ok(top(1.2) > .015 && top(1.2) < top(1.5), 'a crista segue para trás e some aos poucos');
});
test('de lado, a frente desce em rampa quase reta do para-brisa até o farol e o bico', () => {
  for (const [z, a, b] of [[0, .85, 1.70], [.60, .75, 1.45]]) { const y0 = deckY(a, z), y1 = deckY(b, z); for (let x = a; x < b; x += .05) { const line = y0 + (y1 - y0) * (x - a) / (b - a); assert.ok(Math.abs(deckY(x, z) - line) < .034, `fora da rampa em x ${x.toFixed(2)}, z ${z}: ${(deckY(x, z) - line).toFixed(3)}`); } }
});
test('farol encaixado: parede por fora que baixa até o para-choque, fundo liso e chapa sem vinco em volta', () => {
  const wall = HEAD.z + .09; const X = HEAD.x; assert.ok(deckY(X + .04, wall) > deckY(X + .04, HEAD.z) + .04, 'parede ao lado do farol'); assert.ok(deckY(X + .04, wall) < HEAD.y + .04, 'sem tapar o farol visto de frente');
  for (let x = X + .02, last = 9; x < X + .21; x += .02) { assert.ok(deckY(x, HEAD.z) < HEAD.y - .09, `fundo tampado em x ${x.toFixed(2)}`); const y = deckY(x, wall - (x - X - .02) * .3); assert.ok(y < last + .002, 'a borda só desce'); last = y; }
  for (const x of [1.2, 1.3, 1.34]) for (let z = .36; z <= .68; z += .01) { const c = deckY(x, z - .02) + deckY(x, z + .02) - 2 * deckY(x, z); assert.ok(Math.abs(c) < .012, `vinco em x ${x}, z ${z.toFixed(2)}: ${c}`); }
});
test('capotas: dianteira até o arco, traseira do arco para trás e completa com as duas', () => {
  const span = roof => { const car = new Car(); car.apply({ ...DEFAULTS, roof }); return new Box3().setFromObject(car.slots.roof.g); };
  const all = span('completa'), front = span('dianteira'), rear = span('traseira');
  assert.ok(Math.abs(front.max.x - all.max.x) < .01 && front.min.x > -.68 && front.min.x < -.6, `dianteira ${front.min.x}`);
  assert.ok(Math.abs(rear.min.x - all.min.x) < .01 && rear.max.x < -.3, `traseira ${rear.max.x}`);
});
test('diâmetro do volante segue a medida escolhida em todos os modelos', () => {
  const M = new Car().M;
  for (const { v } of FIELDS.find(f => f.id === 'steering').options) for (const d of [30, 36, 42]) { const b = new Box3().setFromObject(steeringWheel(M, v, d)); assert.ok(Math.abs(b.max.x - b.min.x - d / 100) < .004, `${v} ${d}: ${b.max.x - b.min.x}`); }
});
test('farol de milha opcional, com o topo na linha do farolete e centralizado na fibra', () => {
  const car = new Car(); const find = (fog, name) => { car.apply({ ...DEFAULTS, fog }); car.updateMatrixWorld(true); return car.slots.small.g.children.filter(o => o.name === name).map(o => new Box3().setFromObject(o)); };
  assert.equal(find('sem', 'Farol de milha').length, 0); const fog = find('com', 'Farol de milha'), mark = find('com', 'Farolete'); assert.equal(fog.length, 2);
  for (const b of fog) { assert.ok(Math.abs(b.max.y - mark[0].max.y) < .01); assert.ok(b.max.y < .349 && b.min.y > .205, 'cabe entre o para-choque e a borda'); assert.ok(b.max.y - b.min.y > .07, 'mais alto que antes'); }
});
test('cada circuito acende só as suas luzes, e o pisca separa os lados', () => {
  const car = new Car(); car.apply(DEFAULTS); const M = car.M, lit = p => { car.setLights(p, true); return Object.entries(M).filter(([, m]) => m.emissiveIntensity > 0 && m.emissive?.getHex()).map(([k]) => k).sort().join(); };
  assert.equal(lit({}), ''); assert.equal(lit({ drl: true }), 'lampDrl'); assert.equal(lit({ farolete: true }), 'frontAmberL,frontAmberR,lampPlate,plate', 'a luz da placa acende com o farolete'); assert.ok(lit({ tras: true }).includes('lampPlate')); assert.equal(lit({ re: true }), 'lampReverse');
  assert.equal(lit({ pisca: 'dir' }), 'frontAmberR,green,rearAmberR'.split(',').concat('rearTurnR').sort().join()); car.setLights({ pisca: 'alerta', farolete: true }, false); assert.equal(M.frontAmberR.emissiveIntensity, 0);
  lit({ tras: true }); const low = M.lampRed.emissiveIntensity; lit({ tras: true, freio: true }); assert.ok(M.lampRed.emissiveIntensity > low * 2);
  lit({ painel: true }); assert.ok(M.dials.speed.emissiveIntensity > 0);
  const all = Object.fromEntries(CIRCUITS.flatMap(g => g.items).map(([id]) => [id, true])), w = wired(all, { ...DEFAULTS, head: 'classico', tail: 'fume', fog: 'sem' }); assert.deepEqual([w.drl, w.re, w.milha, w.farol], [false, false, false, true]);
});
test('placa da frente mais baixa que a de trás, dentro da saia, que desce até perto do chão', () => {
  const car = new Car(); car.apply(DEFAULTS); car.updateMatrixWorld(true); const [f, r] = car.slots.plates.g.children.map(o => new Box3().setFromObject(o)); let body; car.traverse(o => { if (o.name === 'Carroceria') body = o; });
  const h = b => b.max.y - b.min.y; assert.ok(h(f) < h(r) - .012); const hits = y => new Raycaster(new Vector3(3, y, .24), new Vector3(-1, 0, 0), 0, 1.4).intersectObject(body).length;
  assert.ok(hits(.24) > 0, 'a saia chega perto do chão'); assert.equal(hits(.215), 0, 'faixa baixa, que acaba na linha da placa'); assert.ok(Math.abs(f.min.y - .23) < .015); assert.ok(f.min.y > .205 && f.max.y < .35);
  for (const y of [f.min.y + .004, .276, f.max.y - .004]) { const hit = new Raycaster(new Vector3(3, y, .03), new Vector3(-1, 0, 0)).intersectObject(body)[0]; assert.ok(f.max.x > hit.point.x, `placa na frente da saia em ${y}`); }
});
test('farol num rebaixo só: a parede de fora sobe ao lado da lente e o fundo desce sem degrau até a ponta', () => {
  assert.ok(deckY(HEAD.x + .02, HEAD.z + .105) > HEAD.y - .01, 'a lateral protege a lente'); assert.ok(deckY(HEAD.x + .02, HEAD.z) < HEAD.y - .09);
  let last = Infinity; for (let x = HEAD.x + .03; x < HEAD.x + .18; x += .01) { const y = deckY(x, HEAD.z); assert.ok(y < last + .002 && last - y < .03 || last === Infinity, `sem calombo em ${x.toFixed(2)}`); last = y; }
});
test('farolete dianteiro encosta no para-choque e fica rente à fibra, com dois parafusos', () => {
  const car = new Car(); car.apply(DEFAULTS); car.updateMatrixWorld(true); const marks = car.slots.small.g.children.filter(o => o.name === 'Farolete').map(o => new Box3().setFromObject(o));
  const bumper = new Box3().setFromObject(car.slots.bumpers.g.children[0]); assert.equal(marks.length, 2);
  for (const b of marks) { assert.ok(b.max.y > bumper.min.y - .015, 'encosta no para-choque'); assert.ok(b.max.y - b.min.y > .044 && b.max.y - b.min.y < .056); }
});
test('plaquinha M150 BUGRE: de série, do lado direito, entre a tampa do motor e qualquer lanterna', () => {
  const car = new Car(), box = o => new Box3().setFromObject(o);
  for (const tail of FIELDS.find(f => f.id === 'tail').options.map(o => o.v)) for (const tailFit of ['saliente', 'embutida']) {
    car.apply({ ...DEFAULTS, tail, tailFit }); car.updateMatrixWorld(true); const b = box(car.slots.badge.g), lamps = car.slots.tail.g.children.map(box).filter(l => l.max.z > 0);
    assert.ok(b.min.z > .285 && b.max.z < .485 && b.max.y < .768); for (const l of lamps) assert.ok(b.min.y > l.max.y + .002, `${tail} ${tailFit}: ${b.min.y} ${l.max.y}`);
    const panel = []; car.slots.body.g.traverse(o => { if (o.isMesh && o.material === car.M.paint) panel.push(o); }); for (const [y, z] of [[.748, .33], [.730, .43]]) { const h = new Raycaster(new Vector3(-3, y, z), new Vector3(1, 0, 0)).intersectObjects(panel)[0]; assert.ok(h.point.x > b.min.x && h.point.x - b.max.x < .003, 'encostada no painel'); }
  }
});
test('lanternas embutidas recortam a fibra e ficam rentes, e as salientes ficam para fora', () => {
  for (const tail of ['kombi', 'led']) {
    const back = tailFit => { const car = new Car(); car.apply({ ...DEFAULTS, tail, tailFit }); car.updateMatrixWorld(true); let body; car.traverse(o => { if (o.name === 'Carroceria') body = o; }); return { car, body, x: new Box3().setFromObject(car.slots.tail.g).min.x }; };
    const a = back('saliente'), b = back('embutida'), z = tail === 'kombi' ? .47 : .398, hit = b => new Raycaster(new Vector3(-3, .652, z), new Vector3(1, 0, 0), 0, 1.3).intersectObject(b.body, false).length;
    assert.ok(b.x > a.x + .012, tail); assert.ok(hit(a) > 0); assert.equal(hit(b), 0, 'a fibra fica aberta atrás da lanterna');
    b.car.apply({ ...DEFAULTS, tail, tailFit: 'saliente' }); let body; b.car.traverse(o => { if (o.name === 'Carroceria') body = o; }); assert.ok(hit({ body }) > 0, 'voltar fecha o recorte');
  }
});
test('aro separado na frente e atrás, sem mudar o diâmetro do pneu', () => {
  const car = new Car(), face = w => new Box3().setFromObject(w.children.find(o => o.isGroup)), size = b => b.max.y - b.min.y;
  car.apply({ ...DEFAULTS, rimF: '13', rimR: '17' }); car.updateMatrixWorld(true); const [f, , r] = car.slots.wheels.g.children;
  assert.ok(Math.abs(size(face(r)) - size(face(f)) - 4 * .0254) < .01); for (const w of [f, r]) assert.ok(Math.abs(size(new Box3().setFromObject(w)) - 2 * WHEEL.r) < .02);
});
test('todo piso do catálogo tem textura, e o estúdio continua o padrão', () => {
  const ids = FIELDS.find(f => f.id === 'floor').options.map(o => o.v); assert.equal(DEFAULTS.floor, 'estudio'); assert.deepEqual(ids.filter(v => v !== 'estudio').sort(), Object.keys(FLOOR_SIZE).sort());
});
test('borda da chapa acima do para-choque é uma linha contínua, sem ondas, da placa até a quina', () => {
  const [h] = contour(.45, 0, o => o.x > 1.72 && o.z > .01, .0115); let last, slope; const ys = h.map(o => deckY(o.x, o.z));
  const flat = h.map((o, i) => [o, ys[i]]).filter(([o]) => o.z < .5).map(([, y]) => y); assert.ok(Math.max(...flat) - Math.min(...flat) < .016, `paralela ao para-choque (${(Math.max(...flat) - Math.min(...flat)).toFixed(3)})`);
  h.forEach((o, i) => { if (last !== undefined) { const d = ys[i] - last; assert.ok(d > -.0015, `não desce em z ${o.z.toFixed(2)}`); if (slope !== undefined) assert.ok(Math.abs(d - slope) < .006, `sem quina em z ${o.z.toFixed(2)}`); slope = d; } last = ys[i]; });
});
test('pneu tem sulcos de verdade, lateral abaulada e a medida certa escrita', () => {
  assert.equal(tyreSize(195, 15), '195/60 R15'); const car = new Car(); car.apply(DEFAULTS); car.updateMatrixWorld(true); const w = car.slots.wheels.g.children[0], c = w.position;
  const top = z => new Raycaster(new Vector3(c.x, 2, c.z + z), new Vector3(0, -1, 0)).intersectObject(w, true)[0].point.y; assert.ok(top(-.115) - top(-.0305 - .0135) > -.01);
  const ys = Array.from({ length: 80 }, (_, i) => top(-.03 - i * .0018)); assert.ok(Math.max(...ys) - Math.min(...ys) > .005, 'sulco fundo'); assert.ok(Math.max(...ys) < 2 * WHEEL.r + .006);
});
test('quina de cima da traseira é abaulada: o topo cai em curva até a lateral, sem canto vivo', () => {
  const car = new Car(); car.apply(DEFAULTS); car.updateMatrixWorld(true); let body; car.traverse(o => { if (o.name === 'Carroceria') body = o; });
  const wide = (x, y) => new Raycaster(new Vector3(x, y, 2), new Vector3(0, 0, -1)).intersectObject(body, false)[0].point.z;
  for (const [x, min] of [[-1.4, .07], [-1.6, .07], [-1.75, .05]]) { const top = new Raycaster(new Vector3(x, 2, .5), new Vector3(0, -1, 0)).intersectObject(body, false)[0].point.y; assert.ok(wide(x, top - .14) - wide(x, top - .025) > min, `arredonda em ${x}: ${(wide(x, top - .14) - wide(x, top - .025)).toFixed(3)}`); }
});
test('topo da traseira desce em linha reta do santantônio até a ponta', () => {
  for (const z of [0, .4]) { const fall = (a, b) => (deckY(a, z) - deckY(b, z)) / (a - b); assert.ok(Math.abs(fall(-1.25, -1.9) - .09) < .025, `inclinação ${fall(-1.25, -1.9)}`); assert.ok(Math.abs(fall(-1.3, -1.6) - fall(-1.6, -1.9)) < .04, 'sem quebra no meio'); }
});
test('rebaixo do farol é um oval: redondo visto de frente, comprido visto de cima, com ponta redonda e chapa em toda a volta', () => {
  const deep = (f, d) => deckY(HEAD.x + f, HEAD.z + d, true) - deckY(HEAD.x + f, HEAD.z + d), span = f => { const l = []; for (let d = -.2; d < .2; d += .002) if (deep(f, d) > .008) l.push(d); return l.length ? [l[0], l.at(-1)] : null; };
  const side = span(.05), near = span(.16), tip = span(.25); assert.ok(side[1] - side[0] > .215 && side[1] - side[0] < .26, `largura ao lado da lente ${side}`); assert.ok(near[1] - near[0] > .19, `segue largo ${near}`); assert.ok(tip && tip[1] - tip[0] > .07 && tip[1] - tip[0] < near[1] - near[0], `ponta redonda ${tip}`); assert.equal(span(.33), null, 'acaba antes do para-choque');
  for (const f of [.05, .1, .16]) { const [a, b] = span(f); assert.ok(Math.abs(a + b) < .03, `centrado na lente em ${f}: ${a} ${b}`); }
});
test('bolha do farol: contorno oval e regular, igual dos dois lados, sem reentrância, apoiado na chapa', () => {
  const N = 96, { rim, foot } = bubble(N), turn = rim.map((p, i) => { const q = rim[(i + 1) % N], r = rim[(i + 2) % N]; return (q[0] - p[0]) * (r[2] - q[2]) - (q[2] - p[2]) * (r[0] - q[0]); });
  assert.ok(turn.every(t => t > -1e-6) || turn.every(t => t < 1e-6), 'sempre curva para o mesmo lado'); const len = k => Math.max(...rim.map(p => p[k])) - Math.min(...rim.map(p => p[k])); assert.ok(len(2) > .24 && len(2) < .28, `largura ${len(2)}`); assert.ok(len(0) > .33 && len(0) < .40, `comprimento ${len(0)}`);
  rim.forEach(([x, y, z], i) => { const gap = y - deckY(x, z); assert.ok(gap > 0 && gap < .024, `borda ${i} a ${gap} da chapa`); assert.ok(foot[i][1] < deckY(foot[i][0], foot[i][2]), 'a base entra na chapa'); });
});
test('protuberância do farol nasce no para-brisa, cresce sem vale até o aro e é mais alta sobre a lente', () => {
  const rise = x => deckY(x, .56, true) - deckY(x, .36, true); let last = -1; for (let x = .9; x <= 1.5; x += .05) { assert.ok(rise(x) > last - .001, `x ${x.toFixed(2)}`); last = rise(x); } assert.ok(rise(1.5) > .055 && rise(1.0) < .012);
  for (const x of [1.35, 1.4, 1.45]) for (let z = .36; z < .56; z += .02) assert.ok(deckY(x, z + .02) > deckY(x, z) - .0025, `vale em ${x} ${z}`);
});
test('barra do santantônio é um arco leve, mais alto no centro', () => {
  const car = new Car(); car.apply(DEFAULTS); car.updateMatrixWorld(true); const top = z => Math.max(...[-.4, -.45, -.5, -.55].flatMap(x => new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0)).intersectObject(car.slots.hoop.g, true).slice(0, 1).map(h => h.point.y)));
  assert.ok(top(0) > top(.25) && top(.25) > top(.45)); const rise = top(0) - top(.5); assert.ok(rise > .025 && rise < .06, `flecha ${rise}`);
});
test('olhando no sentido do facho, nenhuma chapa passa na frente da lente', () => {
  const edge = contour(.5, 0, o => o.x > 1.105, .012)[0], wide = x => edge.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a).z;
  for (let a = 0; a < 24; a++) { const t = a / 24 * Math.PI * 2, y = HEAD.y + .092 * Math.sin(t), z = HEAD.z + .092 * Math.cos(t); for (let x = HEAD.x + .03; x < NOSE - .02; x += .01) if (z < wide(x)) assert.ok(deckY(x, z) < y + .004, `tapa a lente em x ${x.toFixed(2)}, ângulo ${a * 15}: ${(deckY(x, z) - y).toFixed(3)}`); }
});
test('chapa acima do farol acompanha o aro em arco, dos dois lados', () => {
  const x = HEAD.x - .03, top = deckY(x, HEAD.z); for (const d of [-.09, .09]) { const fall = top - deckY(x, HEAD.z + d); assert.ok(fall > .018 && fall < .07, `queda de ${fall} em ${d}`); }
});
test('farolete dianteiro: lente com relevo sobre base clara e parafusos no fundo dos furos', () => {
  const car = new Car(); car.apply(DEFAULTS); const g = car.slots.small.g.children, count = n => g.filter(o => o.name === n).length; assert.equal(count('Farolete'), 2); assert.equal(count('Base do farolete'), 2);
  const uv = g.find(o => o.name === 'Farolete').geometry.attributes.uv; assert.ok(Math.max(...uv.array) <= 1 && Math.min(...uv.array) >= 0);
});
test('roda gaúcha: seis braços, seis janelas, aba lisa e cromado que só os braços perdem quando a cor muda', () => {
  const car = new Car(); car.apply({ ...DEFAULTS, wheel: 'gaucha' }); car.updateMatrixWorld(true); const w = car.slots.wheels.g.children[0], M = car.M, ray = new Raycaster(), o = new Vector3(), d = new Vector3();
  const depth = (r, a) => { o.set(r * Math.cos(a), r * Math.sin(a), .3).applyMatrix4(w.matrixWorld); d.set(0, 0, -1).transformDirection(w.matrixWorld); ray.set(o, d); return ray.intersectObject(w, true)[0].distance - .3; };
  const open = Array.from({ length: 180 }, (_, i) => depth(.112, i * Math.PI / 90) > .11), edges = open.filter((v, i) => v !== open.at(i - 1)).length; assert.equal(edges, 12);
  const lip = Array.from({ length: 24 }, (_, i) => depth(.187, i * Math.PI / 12)); assert.ok(Math.max(...lip) - Math.min(...lip) < 1e-3);
  assert.equal(M.rimCast.metalness, 1); assert.ok(M.rimPolish.roughness < .1); car.apply({ ...DEFAULTS, wheel: 'gaucha', rimColor: '#b3202a' }); assert.equal(M.rimCast.color.getHexString(), 'b3202a'); assert.ok(M.rimCast.metalness < .5); assert.equal(M.rimPolish.metalness, 1);
});
test('para-lamas se alargam só no eixo em que o pneu passa da carroceria, cobrem o pneu e voltam à forma original', () => {
  const car = new Car({ joined: true }); car.apply(DEFAULTS); assert.deepEqual(car.fenders, { front: 0, rear: 0 }); const skin = () => car.slots.body.g.children.map(o => Float32Array.from(o.geometry.attributes.position.array)), first = skin();
  const half = wx => { let arch = 0; const v = new Vector3(); car.slots.body.g.traverse(o => { if (o.material !== car.M.paint) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); if (v.y > .5 && Math.abs(Math.hypot(v.x - wx, v.y - .29) - .36) < .015) arch = Math.max(arch, v.z); } }); return arch; };
  const loose = new Car(), tyre = (x, c) => { loose.apply(c); loose.updateMatrixWorld(true); const b = new Box3(); loose.slots.wheels.g.children[x > 0 ? 0 : 2].traverse(o => { if (o.material === loose.M.tyre) b.expandByObject(o); }); return b.max.z; };
  const f0 = half(1.112), r0 = half(-1.09);
  car.apply({ ...DEFAULTS, trackF: '60' }); assert.ok(car.fenders.front > .03 && car.fenders.rear === 0); assert.ok(half(1.112) - f0 > .03); assert.ok(Math.abs(half(-1.09) - r0) < 1e-6);
  for (const o of [{ wheel: 'gaucha' }, { trackF: '80', trackR: '80', wheel: 'gaucha', tyreF: '225', tyreR: '225' }, { trackR: '45', tyreR: '225', tyre: 'terra' }]) { car.apply({ ...DEFAULTS, ...o }); for (const wx of [1.112, -1.09]) { const t = tyre(wx, { ...DEFAULTS, ...o }); assert.ok(t > .7 && half(wx) > t, `${JSON.stringify(o)} em ${wx}: pneu ${t}, aba ${half(wx)}`); } }
  for (const o of car.slots.body.g.children) for (const v of [o.geometry.attributes.position.array, o.geometry.attributes.normal.array]) assert.ok(v.every(Number.isFinite));
  car.apply(DEFAULTS); skin().forEach((a, i) => assert.deepEqual(a, first[i]));
});
test('túnel de vento: o ar entra com velocidade 1, para no carro, acelera por cima dele e não se acumula', () => {
  const h = .2, grid = tunnel(h), car = new Car(); car.apply(DEFAULTS); const mask = voxels(car, grid), flow = solve(mask, grid.dims, { steps: 60 }), air = sampler(flow, grid), v = [0, 0, 0], [nx, ny, nz] = grid.dims;
  assert.ok(flow.mean.every(Number.isFinite)); assert.ok(mask.reduce((a, b) => a + b, 0) > 300);
  assert.ok(air(3.2, 1.2, 0, v)); assert.ok(Math.abs(v[0] + 1) < .15, `entrada ${v}`); assert.ok(!air(1.6, .5, 0, v), 'dentro da frente é sólido');
  const speed = (x, y, z) => { air(x, y, z, v); return Math.hypot(...v); }; assert.ok(speed(0, 1.8, 0) > 1.03, `por cima ${speed(0, 1.8, 0)}`); assert.ok(speed(-2.4, .6, 0) < .7, `esteira ${speed(-2.4, .6, 0)}`);
  const flux = i => { let s = 0; for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) { const id = i + nx * (j + ny * k); if (!flow.solid[id]) s -= flow.mean[id * 3]; } return s; }; assert.ok(Math.abs(flux(nx - 4) / flux(3) - 1) < .05, `vazão ${flux(nx - 4)} ${flux(3)}`);
  const line = trace(air, [3.2, 1.3, .3]); assert.ok(line.at(-1)[0] < -3 && line.every(p => p.every(Number.isFinite)));
});
test('capota com portas: fecha o vão dos dois lados, presa por fora da cabine, com janela transparente e borda de lona', () => {
  const car = new Car(); car.apply({ ...DEFAULTS, roof: 'fechada' }); car.updateMatrixWorld(true); const ray = new Raycaster(), all = []; car.slots.roof.g.traverse(o => o.isMesh && !o.isInstancedMesh && all.push(o));
  const panes = all.filter(o => o.name === 'Janela da porta'), cloth = all.filter(o => o.name === 'Pano da porta'); assert.equal(panes.length, 2); for (const p of panes) { assert.ok(p.material.opacity < .2 && p.material.transparent); const b = new Box3().setFromObject(p); assert.ok(b.max.x - b.min.x > .6 && b.max.y - b.min.y > .38, 'janela grande'); }
  const rim = []; car.slots.tub.g.traverse(o => o.isMesh && rim.push(o));
  for (const s of [1, -1]) for (let x = -.34; x <= .44; x += .06) for (let y = .70; y <= 1.08; y += .04) { if (x > .50 - (y - .70) * .72) continue; ray.set(new Vector3(x, y, s * 1.6), new Vector3(0, 0, -s)); const h = ray.intersectObjects(all)[0]; if (y < deckY(x, .69) + .03 && x < -.15) continue; assert.ok(h && h.point.z * s > .5, `vão aberto em ${x.toFixed(2)},${y.toFixed(2)}`); const r = ray.intersectObjects(rim)[0]; assert.ok(!r || r.distance > h.distance - .004, `a guarnição fura o pano em ${x.toFixed(2)},${y.toFixed(2)}`); }
  for (const m of [...panes, ...cloth]) { const n = m.geometry.attributes.normal, p = m.geometry.attributes.position; let out = 0; for (let i = 0; i < p.count; i++) { assert.ok(Number.isFinite(p.getX(i) + n.getX(i))); if (n.getZ(i) * p.getZ(i) > 0) out++; } assert.ok(out / p.count > .97, 'a luz bate por fora'); }
});
test('túnel de vento: nenhum fio passa por dentro do carro, em todas as capotas, e a cabine fechada não recebe ar', () => {
  const h = .2, grid = tunnel(h), car = new Car(), [nx, ny] = grid.dims, [ox, oy, oz] = grid.origin;
  for (const { v: roof } of FIELDS.find(f => f.id === 'roof').options) {
    car.apply({ ...DEFAULTS, roof }); const flow = solve(voxels(car, grid), grid.dims, { steps: 24 }), lines = smoke(sampler(flow, grid), h), near = distance(flow.solid, grid.dims); let inside = 0, cabin = 0, hug = 0;
    for (const l of lines) for (const [x, y, z] of l) { const id = Math.floor((x - ox) / h) + nx * (Math.floor((y - oy) / h) + ny * Math.floor((z - oz) / h)); if (near[id] === 0) inside++; if (near[id] === 1) hug++; if (x > -.5 && x < .1 && y > .6 && y < 1.1 && Math.abs(z) < .4) cabin++; }
    assert.ok(lines.length > 60); assert.ok(hug > 400, `${roof} rente ${hug}`); assert.ok(inside < lines.length * .5, `${roof}: ${inside} pontos dentro do carro`); if (roof === 'fechada') assert.equal(cabin, 0); if (roof === 'sem') assert.ok(cabin > 0);
  }
});
test('túnel de vento: o arrasto estimado acompanha o carro e a força cresce com o quadrado da velocidade', () => {
  const car = new Car(), at = o => { const c = { ...DEFAULTS, ...o }; car.apply(c); return [dragCoefficient(c), frontal(car)]; }, [cx, area] = at({});
  assert.ok(area > 1.4 && area < 1.9, String(area)); for (const { v } of FIELDS.find(f => f.id === 'roof').options) assert.ok(Number.isFinite(at({ roof: v })[0]), v); for (const f of ['rack', 'aux', 'cover']) for (const { v } of FIELDS.find(q => q.id === f).options) assert.ok(Number.isFinite(at({ [f]: v })[0]), v);
  assert.ok(at({ roof: 'fechada' })[0] < at({ roof: 'completa' })[0] && at({ roof: 'completa' })[0] < cx); assert.ok(at({ dropF: '13', dropR: '13' })[0] < cx); const bike = at({ rack: 'bicicleta' }); assert.ok(bike[0] > cx && bike[1] > area); assert.ok(at({ tyreR: '255' })[0] > cx); assert.ok(dragCoefficient(DEFAULTS, { bonnet: 1 }) > cx);
  const a = dragForce(cx, area, 50), b = dragForce(cx, area, 100); assert.ok(Math.abs(b.force / a.force - 4) < 1e-9 && Math.abs(b.power / a.power - 8) < 1e-9); assert.ok(Math.abs(dragForce(.5, 2, 36).force - 60) < 1e-9);
  const w = new Wind(car); assert.equal(w.figures(DEFAULTS), null, 'sem cálculo, sem número');
});
test('túnel de vento recalcula quando a forma muda e não quando a cor muda', () => {
  const car = new Car(), w = new Wind(car), key = o => { const c = { ...DEFAULTS, ...o }; car.apply(c); return w.shape(c); }, base = key({});
  assert.equal(key({ paint: '#c8102e' }), base); for (const o of [{ roof: 'completa' }, { dropF: '6' }, { trackR: '60' }, { rack: 'bicicleta' }, { mirror: 'redondo' }]) assert.notEqual(key(o), base, JSON.stringify(o));
});
test('pneu não atravessa a chapa do para-lama com o carro rebaixado', () => {
  const car = new Car(), ray = new Raycaster(), o = new Vector3(), back = new Vector3(0, 0, -1);
  for (const c of [{ dropF: '9', dropR: '9' }, { dropF: '11', dropR: '13' }, { dropF: '13', dropR: '13', rimF: '17', rimR: '17' }, { wheel: 'gaucha', dropF: '13', dropR: '13', tyreF: '225', tyreR: '255' }, { wheel: 'gaucha', dropF: '9', dropR: '9' }, { wheel: 'gaucha', dropF: '9', dropR: '2', tyreF: '225' }, { wheel: 'gaucha', trackF: '80', trackR: '80', tyreF: '225', tyreR: '225', dropF: '9', dropR: '9' }, { dropF: '5', trackF: '40' }]) {
    car.apply({ ...DEFAULTS, ...c }); car.updateMatrixWorld(true); const skin = car.slots.body.g.children[0], top = (x, y) => Math.hypot(x, y);
    for (const [i, wx, ax, r] of [[0, WHEEL.front, ...ARCH.front], [2, WHEEL.rear, ...ARCH.rear]]) for (let a = -.9; a <= .9; a += .2) for (let d = .02; d < .31; d += .024) {
      const x = wx + d * Math.sin(a) * 1, y = WHEEL.y + Math.cos(a) * d, q = car.shell.worldToLocal(o.set(x, y, 0)); if ([0, .25, .5, .75, 1].some(k => top(q.x - ax, q.y - .29 - k * (i ? car.arches.rear : car.arches.front)) < r + .004)) continue; // dentro do arco o pneu aparece mesmo
      ray.set(o.set(x, y, 1.6), back); const t = ray.intersectObject(car.slots.wheels.g.children[i], true)[0]?.distance ?? 9, b = ray.intersectObject(skin)[0]?.distance ?? 9; assert.ok(b < t, `${JSON.stringify(c)} pneu ${i} em ${x.toFixed(2)},${y.toFixed(2)}: pneu ${t}, chapa ${b}`);
    }
  }
});
test('limite do pneu para fora: a chapa cobre só o que passa dele, e o arco sobe para o pneu rebaixado caber', () => {
  const car = new Car(), v = new Vector3(), wide = { ...DEFAULTS, wheel: 'gaucha', trackF: '60', trackR: '60' };
  car.apply(wide); const full = { ...car.fenders }; car.apply({ ...wide, pokeF: '30' }); assert.ok(Math.abs(full.front - car.fenders.front - .036) < 2e-4); assert.equal(car.fenders.rear, full.rear);
  car.apply({ ...wide, pokeF: '100', pokeR: '100' }); assert.deepEqual(car.fenders, { front: 0, rear: 0 }); assert.deepEqual(car.arches, { front: 0, rear: 0 });
  car.apply({ ...DEFAULTS, pokeF: '100', pokeR: '100' }); assert.deepEqual(car.fenders, { front: 0, rear: 0 });
  for (const o of [{ dropF: '13', dropR: '13', pokeF: '30', pokeR: '30' }, { dropF: '9', dropR: '9', pokeF: '5', pokeR: '5' }, { dropF: '9', dropR: '9', pokeF: '100', pokeR: '100' }, { dropF: '6', dropR: '0', pokeF: '40' }, { dropF: '0', dropR: '9', pokeR: '40' }]) {
    car.apply({ ...wide, ...o }); car.updateMatrixWorld(true); const skin = car.slots.body.g.children[0], p = skin.geometry.attributes.position; let inside = 0;
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(skin.matrixWorld); for (const [x, k] of [[WHEEL.front, 'pokeF'], [WHEEL.rear, 'pokeR']]) if (+o[k] && Math.abs(v.z) > .66 && v.y > WHEEL.y + .05 && Math.hypot(v.x - x, v.y - WHEEL.y) < WHEEL.r) inside++; }
    assert.equal(inside, 0, JSON.stringify(o)); assert.ok(skin.geometry.attributes.normal.array.every(Number.isFinite));
  }
});
test('tampa do motor: fechada fica rente, abre girando na dobradiça sem encostar no santantônio, e o motor cabe embaixo dela', () => {
  const car = new Car({ joined: true }), box = o => new Box3().setFromObject(o); car.apply({ ...DEFAULTS, scoops: 'sem', stripe: 'dupla' }); car.updateMatrixWorld(true);
  const lid = car.slots.lid.g, ray = (x, z) => new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0)).intersectObject(lid, true)[0]?.point.y;
  assert.equal(car.slots.engine, undefined, 'o motor só é montado ao abrir'); assert.ok(Math.abs(ray(-1.55, .3) - deckY(-1.55, .3)) < .002); assert.ok(Math.abs(ray(-1.55, .1) - deckY(-1.55, .1) - .0022) < .001, 'a faixa anda com a tampa');
  const closed = box(lid); car.opened = true; car.apply({ ...DEFAULTS, stripe: 'dupla' }); car.setLid(1); car.updateMatrixWorld(true); const open = box(lid);
  assert.ok(open.max.y > closed.max.y + .4); assert.ok(car.slots.engine.g.visible);
  const v = new Vector3(); let n = 0; for (const e of [{}, ...['ej22', 'ej25', 'ej20', 'ej25d'].flatMap(engine => ['sem', 'com', 'intercooler'].map(turbo => ({ engine, turbo })))]) { car.apply({ ...DEFAULTS, ...e }); car.updateMatrixWorld(true); car.slots.engine.g.traverse(o => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); assert.ok(Number.isFinite(v.x)); if (v.y > deckY(v.x, v.z) - .024 || v.x < -1.86 || v.x > -1.33 || Math.abs(v.z) > .445 || v.y < .37) n++; } }); assert.equal(n, 0, 'motor fora do cofre: ' + JSON.stringify(e)); }
  car.apply({ ...DEFAULTS, tailFit: 'embutida' }); assert.ok(car.slots.lid.g.rotation.z < -1, 'trocar outra peça não fecha a tampa'); car.setLid(0); assert.ok(Math.abs(car.slots.lid.g.rotation.z) < 1e-9); assert.ok(!car.slots.engine.g.visible);
});
test('link do projeto: guarda todas as escolhas, as luzes e o que está aberto, e volta igual', () => {
  for (const p of PRESETS) { const c = sanitize({ ...DEFAULTS, ...p.set, plate: 'MEU 150' }); assert.deepEqual(fromLink(toLink(c)).config, c, p.name); }
  for (const f of FIELDS) for (const v of f.type === 'range' ? [f.min, f.max] : f.type === 'text' ? ['', 'A B 1'] : f.type === 'color' ? [...f.options.map(o => o.v), '#AB12ef'] : f.options.map(o => o.v)) { const c = sanitize({ ...DEFAULTS, [f.id]: String(v) }), back = fromLink(toLink(c)).config; assert.equal(back[f.id].toLowerCase(), c[f.id].toLowerCase(), `${f.id} ${v}`); assert.deepEqual({ ...back, [f.id]: 0 }, { ...c, [f.id]: 0 }); }
  const power = { noite: true, farol: true, pisca: 'alerta' }, open = ['lid', 'bare'], r = fromLink(toLink(DEFAULTS, { power, open })); assert.deepEqual(r.power, power); assert.deepEqual(r.open, open);
  const far = sanitize(Object.fromEntries(FIELDS.map(f => [f.id, f.type === 'range' ? String(f.min || f.max) : f.type === 'text' ? 'ABC1D23' : f.options.at(-1).v]))); assert.ok(toLink(far, { power, open }).length < 1100, 'cabe em qualquer conversa');
});
test('link do projeto: guarda a posição da câmera, e posição ruim ou ausente abre no enquadramento normal', () => {
  const cam = [2.604, 1.5, -6.2, -.5, .45, 0, 1.14, 0], r = fromLink(toLink(DEFAULTS, { cam })); assert.deepEqual(r.cam, [2.6, 1.5, -6.2, -.5, .45, 0, 1.14, 0]); assert.deepEqual(r.config, sanitize(DEFAULTS));
  assert.equal(fromLink(toLink(DEFAULTS)).cam, null); for (const c of ['', '1_2_3', '1_2_3_4_5_6_x_0', '1e9_1_1_0_0_0_1_0', '0_1_0_0_1_0_1_0', '1_-1_1_0_0_0_1_0', '1_1_1_0_0_0_0_0', '1_1_1_0_0__1_0']) assert.equal(fromLink('#v=1&cam=' + c).cam, null, c);
});
test('link do projeto: endereços sem projeto ou adulterados não quebram nada', () => {
  for (const h of ['', '#', undefined, '#painel', '#v=2&paint=b3202a']) assert.equal(fromLink(h), null); const r = fromLink('#v=1&paint=<script>&wheel=nada&dropF=1e9&plate=%3Cb%3E&luz=x.farol&aberto=y&__proto__=1');
  assert.deepEqual(r.power, { farol: true }); assert.deepEqual(r.open, []); assert.equal(r.config.paint, LINK_BASE.paint); assert.equal(r.config.wheel, LINK_BASE.wheel); assert.equal(r.config.plate, 'B'); assert.deepEqual(r.config, sanitize(r.config));
});
test('link curto: o nome digitado vira endereço, e todo projeto passa na validação do servidor', () => {
  for (const [a, b] of [['Bugre do Zé', 'bugre-do-ze'], ['  --Meu__Bugre!! 150 ', 'meu-bugre-150'], ['../../etc', 'etc'], ['ação', 'acao'], ['🚗', ''], [null, ''], ['a'.repeat(39) + ' b', 'a'.repeat(39)]]) assert.equal(slug(a), b);
  const php = readFileSync(new URL('../projeto.php', import.meta.url), 'utf8'), rule = k => new RegExp(php.match(new RegExp(`const ${k} = '/(.*)/D';`))[1]), ok = rule('PROJETO'), name = rule('NOME');
  const all = Object.fromEntries(FIELDS.map(f => [f.id, f.type === 'range' ? String(f.max) : f.type === 'text' ? 'AB 1-23' : f.options.at(-1).v])), full = toLink({ ...all, paint: '#123456' }, { power: Object.fromEntries([...CIRCUITS.flatMap(g => g.items.map(i => i[0])), 'noite'].map(k => [k, true]).concat([['pisca', TURNS.at(-1)[0]]])), open: ['lid', 'bonnet', 'bare'], cam: [-17.99, 17.99, -17.99, -12.25, 10.55, -10.55, 1.78, 1] });
  for (const h of [full, toLink(DEFAULTS), '#v=1']) assert.match(h.slice(1), ok); assert.ok(full.length < 2000, String(full.length)); assert.ok(FIELDS.length + 2 < 60);
  for (const h of ['v=2&a=b', 'v=1&paint=<x>', 'v=1\r\nX: y', 'v=1&paint=a#b', '']) assert.doesNotMatch(h, ok); for (const n of ['abc', 'bugre-do-ze', 'a'.repeat(40)]) assert.match(n, name); for (const n of ['ab', '-abc', 'abc-', 'a/b', 'a.b', 'A'.repeat(4), 'a'.repeat(41)]) assert.doesNotMatch(n, name);
});
test('links antigos abrem o mesmo carro: toda opção tem base congelada, e estes endereços não podem mudar de sentido', () => {
  for (const f of FIELDS) { assert.ok(f.id in LINK_BASE, `falta ${f.id} em LINK_BASE`); assert.equal(sanitize({ [f.id]: LINK_BASE[f.id] })[f.id], LINK_BASE[f.id], `a base de ${f.id} saiu do catálogo`); }
  // Tudo que dava para escolher na versão 35 continua valendo; opções novas não precisam entrar neste arquivo
  for (const [id, list] of Object.entries(JSON.parse(readFileSync(new URL('./link-v1.json', import.meta.url))))) { const f = FIELDS.find(f => f.id === id); assert.ok(f, `a opção ${id} sumiu do catálogo`); if (f.type === 'range') assert.ok(f.min <= list[0] && f.max >= list[1] && list[2] % f.step === 0, id); else for (const v of list) assert.equal(sanitize({ [id]: v })[id], v, `${id}: ${v} sumiu`); }
  assert.ok(Object.isFrozen(LINK_BASE)); const c = fromLink('#v=1').config; // versão 35, a primeira com links
  for (const [k, v] of Object.entries({ paint: '#f1f3f2', wheel: 'original', head: 'led', tail: 'kombi', fog: 'com', scoops: 'com', seatKind: 'concha', seatIn: 'igual', roof: 'sem', floor: 'estudio', plate: 'BUGRE', dropF: '0', steerD: '36' })) assert.equal(c[k], v, k);
  const old = fromLink('#v=1&paint=f2b705&stripe=dupla&stripeColor=17191b&wheel=fuchs&tyreR=225&dropF=3&dropR=3&head=amarelo&tail=classica&panel=6d3d20&dial=creme&steering=madeira&seat=8a5a34&mirror=redondo&plate=ANOS_70&luz=noite.farol.esq&aberto=lid');
  assert.deepEqual(old.config, { ...LINK_BASE, paint: '#f2b705', stripe: 'dupla', stripeColor: '#17191b', wheel: 'fuchs', tyreR: '225', dropF: '3', dropR: '3', head: 'amarelo', tail: 'classica', panel: '#6d3d20', dial: 'creme', steering: 'madeira', seat: '#8a5a34', mirror: 'redondo', plate: 'ANOS 70' }); assert.deepEqual(old.power, { noite: true, farol: true, pisca: 'esq' }); assert.deepEqual(old.open, ['lid']);
});
test('entradas de ar na tampa do motor: de série, opcionais, abertas para a frente, atrás das dobradiças, e andam com a tampa', () => {
  const car = new Car(), box = o => new Box3().setFromObject(o), named = (g, n) => { const l = []; g.traverse(o => { if (o.name === n) l.push(o); }); return l; }; car.apply({ ...DEFAULTS, stripe: 'dupla' }); car.updateMatrixWorld(true);
  const lid = car.slots.lid.g, [hump] = named(lid, 'Ressalto da tampa'), mouths = named(lid, 'Entrada de ar').map(box), hinges = named(lid, 'Dobradiça da tampa').map(box); assert.equal(DEFAULTS.scoops, 'com'); assert.equal(mouths.length, 2);
  for (const h of hinges) assert.ok(h.min.x > box(hump).max.x, 'o ressalto começa atrás da dobradiça'); assert.ok(hump.geometry.attributes.normal.array.every(Number.isFinite));
  const front = (z, h) => { const x = -1.36, y = deckY(x, z) + h; return new Raycaster(new Vector3(-1.2, y, z), new Vector3(-1, 0, 0), 0, .4).intersectObject(lid, true)[0]; };
  for (const s of [1, -1]) { const h = front(s * .28, .0178); assert.ok(h.object.material === car.M.under || h.object.material === car.M.black, 'boca aberta para a frente'); assert.equal(front(s * .08, .0178).object.material, car.M.paint, 'fibra entre as bocas'); }
  const top = (x, z) => new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0)).intersectObject(lid, true)[0].point.y - deckY(x, z);
  assert.ok(top(-1.38, .28) > .030 && top(-1.38, .28) < .040); let last = 1; for (let x = -1.38; x > -1.78; x -= .02) { const h = top(x, .28); assert.ok(h < last + .0005, 'desce para trás sem calombo'); last = h; } assert.ok(last < .001); for (const x of [-1.40, -1.5, -1.6]) assert.ok(Math.abs(top(x, .1) - top(x, .02) - .0022) < .0012, 'a faixa acompanha o ressalto');
  const shut = box(hump); car.setLid(1); car.updateMatrixWorld(true); const open = box(hump), hoop = []; assert.ok(open.max.y > shut.max.y + .2, 'sobe com a tampa'); car.slots.hoop.g.traverse(o => { if (o.isMesh) hoop.push(o); }); const p = hump.geometry.attributes.position, v = new Vector3();
  for (let i = 0; i < p.count; i += 7) { v.fromBufferAttribute(p, i).applyMatrix4(hump.matrixWorld); const hit = new Raycaster(new Vector3(v.x - 1, v.y, v.z), new Vector3(1, 0, 0), 0, 1).intersectObjects(hoop)[0]; assert.ok(!hit, 'aberta, não encosta no santantônio'); }
  car.apply({ ...DEFAULTS, scoops: 'sem' }); assert.equal(named(car.slots.lid.g, 'Ressalto da tampa').length, 0); assert.equal(sanitize({ scoops: 'xx' }).scoops, 'com');
});
test('motor: as opções do Subaru só valem com o Subaru, e a turbina aparece quando escolhida', () => {
  const shown = c => CATALOG.find(s => s.id === 'motor').fields.filter(f => f.when).map(f => f.when({ ...DEFAULTS, ...c })); assert.deepEqual(shown({}), [false, false]); assert.deepEqual(shown({ engine: 'ej22' }), [true, true]);
  assert.ok(!summary(DEFAULTS).includes('Turbo')); assert.ok(summary({ ...DEFAULTS, engine: 'ej20', turbo: 'com' }).includes('Turbo: Turbo'));
  const car = new Car(); car.opened = true; const has = (c, m) => { car.apply({ ...DEFAULTS, ...c }); let n = 0; car.slots.engine.g.traverse(o => { if (o.material === car.M[m]) n++; }); return n; };
  assert.equal(has({ engine: 'ej22', turbo: 'sem' }, 'engIron'), 0); assert.ok(has({ engine: 'ej22', turbo: 'com' }, 'engIron') > 0); assert.equal(has({ engine: 'fusca', turbo: 'com' }, 'engIron'), 0);
  car.apply({ ...DEFAULTS, engine: 'ej25', hoseColor: '#1747c4', engineColor: '#b21f2a' }); assert.equal(car.M.engHose.color.getHexString(), '1747c4'); assert.equal(car.M.engPaint.color.getHexString(), 'b21f2a');
});
test('tampa do tanque: fechada fica rente, abre girando pela frente sem furar o bico, e o tanque cabe embaixo dela', () => {
  const car = new Car({ joined: true }), c = { ...DEFAULTS, stripe: 'dupla' }, v = new Vector3(), each = (g, f) => g.traverse(o => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) f(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld)); });
  car.apply(c); car.updateMatrixWorld(true); const lid = car.slots.bonnet.g, ray = (x, z) => new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0)).intersectObject(lid, true)[0]?.point.y;
  assert.equal(car.slots.tank, undefined, 'o tanque só é montado ao abrir'); for (const [x, z] of [[.9, .3], [1.3, .4], [1.7, .25]]) assert.ok(Math.abs(ray(x, z) - deckY(x, z)) < .001); assert.ok(Math.abs(ray(1.3, .1) - deckY(1.3, .1) - .0022) < .001, 'a faixa anda com a tampa');
  assert.ok(car.reveal('bonnet', c)); assert.ok(!car.reveal('bonnet', c)); let out = 0; each(car.slots.tank.g, p => { assert.ok(Number.isFinite(p.x)); if (p.y > deckY(p.x, p.z) - .018 || p.y < .32 || p.x < .87 || p.x > 1.76 || Math.abs(p.z) > .445) out++; }); assert.equal(out, 0, 'tanque fora do vão');
  for (const k of [.1, .3, .6, 1]) { car.setLid(k, 'bonnet'); car.updateMatrixWorld(true); let hit = 0; each(lid, p => { if (p.x > 1.782 && p.x < NOSE - .03 && p.y < deckY(p.x, p.z) - .002) hit++; }); assert.equal(hit, 0, `tampa dentro do bico em ${k}`); }
  const open = new Box3().setFromObject(lid, true); assert.ok(open.max.y > 1.4 && open.min.x > 1.6); assert.ok(car.slots.tank.g.visible); assert.equal(car.lid, 0, 'a do motor continua fechada');
  car.apply({ ...c, tailFit: 'embutida' }); assert.ok(car.slots.bonnet.g.rotation.z < -1, 'trocar outra peça não fecha a tampa'); car.setLid(0, 'bonnet'); assert.ok(!car.slots.tank.g.visible);
  // Para-lamas alargados não podem abrir a junta da tampa
  car.apply({ ...c, wheel: 'gaucha', tyreF: '225', trackF: String(FIELDS.find(f => f.id === 'trackF').max), dropF: '9' }); car.shell.position.y = 0; car.shell.rotation.z = 0; car.updateMatrixWorld(true); assert.ok(car.fenders.front > .05);
  for (const x of [1, 1.2, 1.4]) { const z = .47, y = new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0)).intersectObject(car.slots.body.g, true)[0].point.y; assert.ok(Math.abs(y - deckY(x, z)) < .003, `junta em ${x}: ${y - deckY(x, z)}`); }
});
test('tampa do motor aberta: passa um pouco da vertical, não encosta em capota nem bicicleta, e a cordinha liga a tampa à abertura', () => {
  const car = new Car(), v = new Vector3(), each = (g, f) => g.traverse(o => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) f(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld)); });
  car.apply(DEFAULTS); assert.equal(car.cord, undefined); const size = () => { car.updateMatrixWorld(true); const b = new Box3().setFromObject(car.slots.lid.g, true); return b; };
  car.setLid(1); const b = size(); assert.ok(b.max.y > 1.45 && b.max.x > -1.25 && b.max.x < -1.05, 'inclinada para a cabine'); assert.ok(car.cord.visible);
  const y = []; for (const k of [.3, .6, 1]) { car.setLid(k); let lo = 9, ends = 0; each(car.cord, p => { assert.ok(Number.isFinite(p.x)); lo = Math.min(lo, p.y); ends++; }); y.push(lo); } assert.ok(y[0] < y[2] - .05, 'frouxa enquanto sobe, esticada no fim');
  car.setLid(0); assert.ok(!car.cord.visible);
  for (const roof of ['sem', 'completa', 'fechada', 'traseira']) for (const rack of ['sem', 'suporte', 'bicicleta']) { car.apply({ ...DEFAULTS, roof, rack }); for (const k of [.7, 1]) {
    car.setLid(k); car.updateMatrixWorld(true); const front = {}; each(car.slots.lid.g, p => { const i = Math.round(p.y * 50); front[i] = Math.max(front[i] ?? -9, p.x); }); let gap = 9;
    for (const n of ['hoop', 'roof', 'rack']) each(car.slots[n].g, p => { const i = Math.round(p.y * 50); if (Math.abs(p.z) < .5 && front[i] !== undefined) gap = Math.min(gap, p.x - front[i]); }); assert.ok(gap > .01, `${roof} ${rack} ${k}: ${gap}`);
  } }
});
test('suspensão Mekatron: molas nas quatro rodas, que encurtam com o rebaixamento, e a original continua disponível', () => {
  const car = new Car(), springs = o => { car.apply({ ...DEFAULTS, ...o }); car.updateMatrixWorld(true); const l = []; car.slots.axles.g.traverse(m => { if (m.name === 'Mola Mekatron') l.push({ n: m.userData.length, x: new Box3().setFromObject(m).getCenter(new Vector3()) }); }); return l; };
  car.strip(DEFAULTS); const a = springs({}); assert.equal(a.length, 4); for (const x of [1, -1]) for (const z of [1, -1]) assert.equal(a.filter(s => s.x.x * x > 0 && s.x.z * z > 0).length, 1);
  const low = springs({ dropF: '9' }); low.forEach((s, i) => s.x.x > 0 ? assert.ok(a[i].n - s.n > .05 && s.n > .15, `${a[i].n} ${s.n}`) : assert.ok(Math.abs(a[i].n - s.n) < .03)); springs({ dropF: '13', dropR: '13' }).forEach(s => assert.ok(s.n > .09, String(s.n)));
  const key = car.slots.chassis.key; assert.equal(springs({ susp: 'original', dropF: '9', dropR: '9' }).length, 0); assert.notEqual(car.slots.chassis.key, key); assert.equal(DEFAULTS.susp, 'mekatron');
  assert.equal(fromLink('#v=1&paint=f2b705').config.susp, 'original', 'link antigo não muda de suspensão'); assert.equal(fromLink(toLink(DEFAULTS, {})).config.susp, 'mekatron');
});
test('carroceria transparente: mostra a mecânica, acompanha rebaixamento e motor e volta ao normal sem sobras', () => {
  const car = new Car(), v = new Vector3(), wraps = () => { let n = 0; car.traverse(o => { if (o.material?.transparent && !Object.values(car.M).includes(o.material)) n++; }); return n; };
  car.apply(DEFAULTS); const before = voxels(car, tunnel(.1)); assert.equal(car.slots.chassis, undefined, 'só monta quando pedem');
  car.strip(DEFAULTS); car.setXray(1); assert.ok(car.slots.chassis.g.visible && car.slots.axles.g.visible && car.slots.engine.g.visible && car.slots.tank.g.visible); assert.ok(wraps() > 20);
  for (const n of ['body', 'windshield', 'mirrors', 'bumpers', 'hoop', 'tub', 'lid', 'bonnet']) car.slots[n].g.traverse(o => { if (o.isMesh && o.name !== 'Profundidade') assert.ok(o.material.transparent, n + ' também é carroceria'); });
  const solid = []; car.slots.dash.g.traverse(o => { if (o.isMesh && !o.material.transparent && o.name !== 'Profundidade') solid.push(o.material); }); assert.ok(!solid.includes(car.M.trim) && !solid.includes(car.M.panel) && solid.includes(car.M.grip), 'do painel sobram volante, relógios e alavancas');
  for (const c of [{}, { susp: 'original' }, { susp: 'original', dropF: '13', dropR: '13' }, { dropF: '13', dropR: '13' }, { dropF: '9', dropR: '0', trackF: '-30', trackR: '-30' }, { dropF: '8', dropR: '8', engine: 'ej25d', turbo: 'com' }, { dropF: '8', trackF: '40', trackR: '40' }]) {
    const cfg = { ...DEFAULTS, ...c }, plain = new Car(); car.apply(cfg); plain.apply(cfg); assert.deepEqual(car.fenders, plain.fenders, 'o ajuste do para-lama não muda'); car.updateMatrixWorld(true);
    for (const n of ['chassis', 'axles']) { let low = 9; car.slots[n].g.traverse(o => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); assert.ok(Number.isFinite(v.x + v.y + v.z)); low = Math.min(low, v.y); assert.ok(v.x > -2.0 && v.x < 2.0 && Math.abs(v.z) < .80, `${n} ${v.toArray()}`); } }); assert.ok(low > (+c.dropF > 9 ? .01 : .03), `${n} acima do chão: ${low}`); }
    assert.ok(wraps() > 20, 'continua transparente depois de mudar uma peça');
  }
  car.apply(DEFAULTS); car.setXray(0); assert.equal(wraps(), 0); assert.ok(!car.slots.chassis.g.visible && !car.slots.engine.g.visible); let extra = 0; car.traverse(o => { if (o.name === 'Profundidade') extra++; }); assert.equal(extra, 0);
  const slots = car.slots; for (const n of ['engine', 'tank']) slots[n].g.removeFromParent(); assert.deepEqual(voxels(car, tunnel(.1)), before, 'a mecânica escondida não entra no túnel de vento');
});
const SOUND = { deck: 'cromado', speaker: 'oval', grille: 'cromado', sub: 'com', ht: 'verde' };
/** Pontos da peça que ficam dentro de outra: raios curtos entre vértices vizinhos que atravessam uma superfície. */
const crossing = (part, others) => {
  const ray = new Raycaster(), a = new Vector3(), b = new Vector3(), c = new Vector3(), hits = new Set(), zone = new Box3().setFromObject(part).expandByScalar(.002), tri = new Box3(), P = [];
  const each = (o, f) => { if (!o.isMesh) return; const p = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : p.count, k = o.isInstancedMesh ? o.count : 1, m = new Matrix4(); for (let q = 0; q < k; q++) { if (o.isInstancedMesh) { o.getMatrixAt(q, m); m.premultiply(o.matrixWorld); } else m.copy(o.matrixWorld); for (let i = 0; i < n; i += 3) { [a, b, c].forEach((v, d) => v.fromBufferAttribute(p, ix ? ix.getX(i + d) : i + d).applyMatrix4(m)); f(); } } };
  for (const g of others) g.traverse(o => { if (o.isMesh && new Box3().setFromObject(o).intersectsBox(zone)) each(o, () => { if (tri.setFromPoints([a, b, c]).intersectsBox(zone)) P.push(...a, ...b, ...c); }); }); if (!P.length) return [];
  const near = new Mesh(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(P, 3)), new MeshBasicMaterial({ side: DoubleSide })), box = new Box3().setFromObject(near), d = new Vector3();
  part.traverse(o => each(o, () => { if (!tri.setFromPoints([a, b, c]).intersectsBox(box)) return; for (const [u, v] of [[a, b], [b, c]]) { d.copy(v).sub(u); const l = d.length(); if (l < 1e-5) continue; ray.set(u, d.divideScalar(l)); ray.far = l; if (ray.intersectObject(near).length) hits.add([u.x, u.y, u.z].map(k => k.toFixed(2)).join()); } }));
  return [...hits];
};
test('som e rádio: o carro abre sem nada, e cada peça cabe sem atravessar painel, volante, alavancas, pedais e bancos', () => {
  for (const k of ['deck', 'speaker', 'sub', 'antenna', 'ht']) { assert.equal(DEFAULTS[k], 'sem'); assert.equal(LINK_BASE[k], 'sem'); }
  const car = new Car(); car.apply(DEFAULTS); for (const k of ['audio', 'antenna', 'ht']) assert.equal(car.slots[k].g.children.length, 0);
  for (const steering of ['esporte', 'fundo']) for (const speaker of ['cinco', 'seis', 'oval']) {
    car.apply({ ...DEFAULTS, ...SOUND, speaker, steering, steerD: '40' }); car.updateMatrixWorld(true); const { audio, ht, dash, seats, tub } = car.slots;
    assert.deepEqual(crossing(audio.g, [seats.g]), []); const held = []; ht.g.traverse(o => { if (o.isMesh && o.name !== 'Braço do suporte') held.push(o); }); assert.deepEqual(crossing(dash.g, held), []); for (const o of held) assert.deepEqual(crossing(o, [dash.g]), []);
    const g = audio.g.children.filter(o => o.name === 'Alto-falante'); assert.equal(g.length, 2); for (const s of g) { assert.deepEqual(crossing(s, [dash.g]), []); assert.deepEqual(crossing(dash.g, [s]), []); }
    const deck = audio.g.children.find(o => o.name === 'Toca-fitas'), b = new Box3().setFromObject(deck); for (const o of dash.g.children) { if (o.material === car.M.trim || o.material === car.M.under) continue; assert.deepEqual(crossing(o, [deck]), []); }
    assert.ok(b.max.y < .705 - .17 && Math.abs((b.min.z + b.max.z) / 2 + .095) < .01, 'embaixo dos três relógios'); assert.ok(b.min.x > .20, 'longe da alavanca de câmbio');
    const box = new Box3().setFromObject(audio.g), cabin = new Box3().setFromObject(tub.g); assert.ok(box.max.z < cabin.max.z && box.min.z > cabin.min.z);
  }
});
test('o visor do toca-fitas e o do rádio acendem com a luz dos instrumentos', () => { const car = new Car(); car.setLights({ painel: true }); for (const k of ['deck', 'ht']) assert.ok(car.M.screens[k].emissiveIntensity > .5); car.setLights({}); for (const k of ['deck', 'ht']) assert.equal(car.M.screens[k].emissiveIntensity, 0); });
test('antena: dos dois lados, apoiada na chapa, sem encostar em capota, para-brisa, espelhos, bagageiro nem tampas abertas', () => {
  const car = new Car(), ray = new Raycaster();
  for (const antenna of ['telescopica', 'chicote', 'curta']) for (const antSide of ['dir', 'esq']) for (const o of [{}, { roof: 'completa' }, { roof: 'fechada' }, { roof: 'traseira' }, { rack: 'bicicleta' }, { mirror: 'redondo', aux: 'santo' }, { tyreF: '225', tyreR: '225', pokeF: '0', trackF: '40', trackR: '40' }]) {
    if (car.slots.lid) { car.setLid(0); car.setLid(0, 'bonnet'); } car.apply({ ...DEFAULTS, antenna, antSide, ...o }); car.updateMatrixWorld(true); const a = car.slots.antenna.g, [it] = a.children, where = `${antenna} ${antSide} ${JSON.stringify(o)}`; assert.equal(Math.sign(it.position.z), antSide === 'dir' ? 1 : -1);
    const p = it.getWorldPosition(new Vector3()); ray.set(new Vector3(p.x, p.y + .3, p.z), new Vector3(0, -1, 0)); ray.far = 9; const h = ray.intersectObject(car.slots.body.g, true)[0]; assert.ok(Math.abs(h.point.y - p.y) < .004, `${where}: ${h.point.y - p.y}`);
    const near = ['roof', 'windshield', 'mirrors', 'rack', 'hoop', 'extras', 'lid', 'bonnet'].map(k => car.slots[k].g); for (const k of [0, .5, 1]) { car.setLid(k); car.setLid(k, 'bonnet'); car.updateMatrixWorld(true); assert.deepEqual(crossing(a, near), [], `${where} ${k}`); }
  }
});
