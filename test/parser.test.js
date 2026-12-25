'use strict';
const assert = require('assert');
const { tokenize, tokensPlain, parseAozora, decodeTextBytes, splitTokens, SAMPLE_TEXT } =
  require('../www/reader.js');

// ルビ: ｜あり / なし
let toks = tokenize('｜漢字《かんじ》と漢字《かんじ》');
assert.strictEqual(toks[0].t, 'ruby');
assert.strictEqual(toks[0].base, '漢字');
assert.strictEqual(toks[0].rt, 'かんじ');
assert.strictEqual(toks[2].t, 'ruby');
assert.strictEqual(tokensPlain(toks), '漢字と漢字');

// 青空文庫ヘッダ・フッタ・見出し・改ページ・注記
const book = parseAozora(SAMPLE_TEXT, 'sample.txt');
assert.strictEqual(book.title, '縦書きの試作');
assert.strictEqual(book.author, 'ゾラック');
const types = book.blocks.map((b) => b.type);
assert.ok(types.includes('h'), '見出しがある');
assert.ok(types.includes('break'), '改ページがある');
const allText = book.blocks.map((b) => tokensPlain(b.tokens)).join('');
assert.ok(!allText.includes('底本'), 'フッタが落ちている');
assert.ok(!allText.includes('記号について'), 'ヘッダ説明が落ちている');
assert.ok(!allText.includes('［＃'), '注記が落ちている');
assert.ok(allText.includes('タリホー'), '本文が残っている');

// 注記・外字
const b2 = parseAozora('題\n著者\n----------\n説明\n----------\n本文※［＃「木＋春」］です［＃傍点］。\n底本：x', 'x.txt');
const t2 = b2.blocks.map((b) => tokensPlain(b.tokens)).join('');
assert.ok(t2.includes('本文〓です。'), '外字と注記の処理: ' + t2);

// Shift_JIS デコード（「あ」= 0x82 0xa0）
assert.strictEqual(decodeTextBytes(new Uint8Array([0x82, 0xa0])), 'あ');
assert.strictEqual(decodeTextBytes(new TextEncoder().encode('あ')), 'あ');

// トークン分割でルビが割れない
const { head, tail } = splitTokens(tokenize('あいう｜漢字《かんじ》えお'), 4);
assert.strictEqual(tokensPlain(head), 'あいう');
assert.strictEqual(tokensPlain(tail), '漢字えお');

console.log('parser tests: all passed');
