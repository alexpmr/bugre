import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Box3, Raycaster, Vector3 } from 'three';
import { CATALOG, DEFAULTS, FIELDS, PRESETS, sanitize, summary } from '../js/catalog.js';
import { VIEWNAMES } from './views.js';
import { Car } from '../js/car/index.js';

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
test('cada seção aponta para uma câmera que existe', () => { for (const c of CATALOG) assert.ok(VIEWNAMES().includes(c.view), c.view); });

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
test('trocar uma peça não refaz as outras', () => {
  const car = new Car(); car.apply(DEFAULTS); const { body, head, wheels } = car.slots;
  car.apply({ ...DEFAULTS, wheel: 'fuchs' }); assert.equal(car.slots.body, body); assert.equal(car.slots.head, head); assert.notEqual(car.slots.wheels, wheels);
});
test('rebaixar desce a carroceria e não as rodas', () => {
  const car = new Car(), y = s => (car.updateMatrixWorld(true), new Box3().setFromObject(car.slots[s].g).min.y); car.apply(DEFAULTS); const [b, w] = [y('body'), y('wheels')];
  car.apply({ ...DEFAULTS, dropF: '9', dropR: '9' }); assert.ok(Math.abs(b - y('body') - .09) < 1e-6); assert.equal(y('wheels'), w); assert.ok(y('body') > .1);
});
test('rebaixar só a frente inclina a carroceria e mantém o eixo de trás', () => {
  const car = new Car(); car.apply({ ...DEFAULTS, dropF: '6' }); car.updateMatrixWorld(true);
  const y = x => new Vector3(x, 0, 0).applyMatrix4(car.shell.matrixWorld).y; assert.ok(Math.abs(y(1.131) + .06) < 1e-3); assert.ok(Math.abs(y(-1.131)) < 1e-3);
});
test('distância lateral move só o eixo escolhido, e a gaúcha já sai mais', () => {
  const car = new Car(), z = i => car.slots.wheels.g.children[i].position.z; car.apply(DEFAULTS); const [f, r, l] = [z(0), z(2), z(1)];
  car.apply({ ...DEFAULTS, trackF: '50' }); assert.ok(Math.abs(z(0) - f - .05) < 1e-9 && Math.abs(z(1) - l + .05) < 1e-9); assert.equal(z(2), r);
  car.apply({ ...DEFAULTS, trackF: '-20' }); assert.ok(Math.abs(z(0) - f + .02) < 1e-9);
  car.apply({ ...DEFAULTS, wheel: 'gaucha' }); assert.ok(Math.abs(z(0) - f - .025) < 1e-9);
});
test('controle deslizante aceita só valores do intervalo e lê o rebaixamento antigo', () => {
  assert.equal(sanitize({ dropF: '99' }).dropF, '9'); assert.equal(sanitize({ trackR: '-999' }).trackR, '-30'); assert.equal(sanitize({ trackR: '12' }).trackR, '10'); assert.equal(sanitize({ dropF: 'x' }).dropF, '0'); assert.equal(sanitize({ dropF: '' }).dropF, '0');
  const old = sanitize({ drop: '6' }); assert.equal(old.dropF + old.dropR, '66');
});
test('lanterna da Kombi fica na quina, curva, com a ré para o centro', () => {
  const car = new Car(); car.apply(DEFAULTS); const t = car.slots.tail.g.children[0], b = new Box3().setFromObject(t);
  assert.ok(b.max.z > .69 && b.max.z < .76, `${b.max.z}`); assert.ok(b.max.x - b.min.x > .08, 'acompanha a curva');
  const z = m => { const q = new Box3(); t.children.filter(o => o.material === m).forEach(o => q.union(new Box3().setFromObject(o))); return q; };
  assert.ok(z(car.M.lampAmber).min.z > z(car.M.lampRed).max.z - .01); assert.ok(z(car.M.lampClear).min.z < z(car.M.lampRed).min.z);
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
test('entre-eixos e largura seguem a medição das fotos', () => {
  const car = new Car(); car.apply(DEFAULTS); const s = new Box3().setFromObject(car.slots.body.g);
  assert.ok(Math.abs(s.max.z - s.min.z - 1.62) < .08);
  const x = car.slots.wheels.g.children.map(w => w.position.x); assert.ok(Math.abs(Math.max(...x) - Math.min(...x) - 2.262) < .001);
});
test('todos os arquivos do site saem com a mesma versão', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), js = new URL('../js/', import.meta.url);
  const files = readdirSync(js, { recursive: true }).map(f => 'js/' + f.replaceAll('\\', '/')).filter(f => f.endsWith('.js'));
  const v = html.match(/js\/app\.js\?v=(\d+)/)[1];
  for (const f of ['css/style.css', ...files]) assert.ok(html.includes(`${f}?v=${v}"`), f);
});
