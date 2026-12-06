// 実行: node --test .config/herdr-app/mods/annotate/compose.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { quote, ordered, compose, QUOTE_MAX } from "./compose.js";

const c = (item, start, quoted, text) => ({ item, start, end: start + quoted.length, quote: quoted, text });

test("引用は各行の頭に > を付ける", () => {
  assert.equal(quote("  1 行目\n2 行目  "), "> 1 行目\n> 2 行目");
});

test("空行を挟んだ選択でも、引用が途中で切れない", () => {
  assert.equal(quote("前の段落\n\n後の段落"), "> 前の段落\n> 後の段落");
});

test("長い引用は上限で切って … を付ける", () => {
  const got = quote("あ".repeat(QUOTE_MAX + 50));
  assert.equal(got, "> " + "あ".repeat(QUOTE_MAX) + "…");
});

test("会話の順、同じ発言の中では前から順に並べる", () => {
  const comments = [c("m2", 5, "x", "3 番目"), c("m1", 9, "x", "2 番目"), c("m1", 0, "x", "1 番目")];
  assert.deepEqual(ordered(comments, ["m1", "m2"]).map((x) => x.text), ["1 番目", "2 番目", "3 番目"]);
});

test("読み込んでいない古い発言へのコメントは先頭に来る", () => {
  const comments = [c("m1", 0, "x", "新しい"), c("old", 0, "x", "古い")];
  assert.deepEqual(ordered(comments, ["m1"]).map((x) => x.text), ["古い", "新しい"]);
});

test("送る文章は「引用 → コメント」を空行で区切る", () => {
  const comments = [c("m2", 0, "弱点は自己申告", " ここは許容する "), c("m1", 0, "棒の色", "緑に固定でいい")];
  assert.equal(compose(comments, ["m1", "m2"]), "> 棒の色\n緑に固定でいい\n\n> 弱点は自己申告\nここは許容する");
});

test("改行のあるコメントはそのまま、画像は場所を 1 行ずつ添える", () => {
  const comments = [{ ...c("m1", 0, "棒の色", "1 行目\n2 行目"), images: ["a.png", "b.jpg"] }];
  assert.equal(compose(comments, ["m1"], (name) => `/img/${name}`),
    "> 棒の色\n1 行目\n2 行目\n画像: /img/a.png\n画像: /img/b.jpg");
});

test("画像だけのコメントは、引用のすぐ下に画像の場所が来る", () => {
  const comments = [{ ...c("m1", 0, "ここ", ""), images: ["a.png"] }];
  assert.equal(compose(comments, ["m1"], (name) => `/img/${name}`), "> ここ\n画像: /img/a.png");
});

const general = (text) => ({ item: null, start: null, end: null, quote: "", text });

test("全体へのコメントは、引用なしで最後に付く。書いた順を保つ", () => {
  const comments = [general("あと、コミットして"), c("m1", 0, "棒の色", "緑でいい"), general("push はまだ")];
  assert.equal(compose(comments, ["m1"]), "> 棒の色\n緑でいい\n\nあと、コミットして\n\npush はまだ");
});

test("全体へのコメントだけでも送れる", () => {
  assert.equal(compose([general("これだけ\n送る")], []), "これだけ\n送る");
});
