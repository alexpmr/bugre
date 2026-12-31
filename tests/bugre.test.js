import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3 } from 'three';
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
});
test('trocar uma peça não refaz as outras', () => {
  const car = new Car(); car.apply(DEFAULTS); const { body, head, wheels } = car.slots;
  car.apply({ ...DEFAULTS, wheel: 'fuchs' }); assert.equal(car.slots.body, body); assert.equal(car.slots.head, head); assert.notEqual(car.slots.wheels, wheels);
});
test('entre-eixos e largura seguem a medição das fotos', () => {
  const car = new Car(); car.apply(DEFAULTS); const s = new Box3().setFromObject(car.slots.body.g);
  assert.ok(Math.abs(s.max.z - s.min.z - 1.62) < .08);
  const x = car.slots.wheels.g.children.map(w => w.position.x); assert.ok(Math.abs(Math.max(...x) - Math.min(...x) - 2.262) < .001);
});
