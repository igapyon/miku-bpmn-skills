# TODO

版数の正本は `package.json` です。新規定義は [分割形式](skills/igapyon-miku-bpmn/references/process-file-format.md) を基本とし、順序と分岐を BPMN XML、作業指示と契約を Markdown に書きます。XML の読み書きには bpmn-moddle を使い、Node.js 用の単一 mjs を配布します。

## これから決めること

- [ ] **可視化。** 設計規約に沿った自動配置と SVG 描画を試作し、閲覧可能な要素と実行可能な要素を区別する。履歴付き HTML に含める項目を決める。
- [ ] **実行範囲の拡張。** 埋め込み Sub-Process と Parallel Gateway を split-run で扱う必要性を検討する。現状はどちらも実行対象外。BPMN 標準への適合をどこまで表明するかも確認する。
- [ ] **実行と再開。** 既存の状態保存と親子復帰について、開発リポジトリの `docs/p9xxxx-execution-ux.md` に沿って残る確認項目を整理する。

- [ ] **変換の範囲。** 既存の XML 入り Markdown との互換性を保ち、契約と本文のうち外部の `.bpmn` に保存・復元する範囲を決める。
- [ ] **候補と根拠の出し方。** activityから、作業の順序や判断がどこまで分かれば候補にするか決める。記録された事実、提案、推定をどう示すか決める。

## 過去のリリースの確認事項

- [x] **公開 Release の配布 ZIP を確認する。** `v0.5.8` の GitHub Actions が成功し、Release に `igapyon-miku-bpmn-skills-0.5.8.zip` が添付されていることを 2027-01-02 に確認した。

## 初版で確かめること

- [x] **例示の配置を検討する。** P00001 と P00002 のプロセスマイニング例を `process-mining/`、対応する定義を `bpmn/` に配置し、各例と親 Process から相互に参照する。
- [x] **別の題材でプロセス発見を試す。** Release 操作の activity に[同梱の5本のプロンプト](skills/igapyon-miku-bpmn/examples/process-mining/P00001/README.md) を適用した。工程の境界、証拠種別、人の判断、例外の扱いを比較し、`skills/igapyon-miku-bpmn/references/process-mining.md` の初稿にまとめた。
- [x] **P00001 を実際の Skill 作成に使う。** miku-review の初稿作成とレビューを行い、初回配布の準備で得た知見を [P00001](skills/igapyon-miku-bpmn/examples/bpmn/P00001/P00001-00000.md) に反映した。
- [ ] 更新後の P00001 を通しで実行し、初回配布の準備結果を P00002 に引き継げることを確認する。
- [ ] activityから2つの再利用可能な Process を見つけて保存し、利用者が指定した順で呼び出す親の Process を組み立てる。生成AIがその順に実行して人への質問を1回挟んで再開できるかと、利用者が記録を指定した場合に結果を activity に残せるかを確認する。

## 開発メモ

2026-11-27 に `igapyon-miku-soft-developer` の Agent Skills 作成手順を確認しました。共有スキルのローカルソースで対象パスの最終コミットは `f1d798c` でした。Agent Skills 作成手順の内容は導入済みのスキルと一致しました。近い既存例として `miku-daybook-skills` の `skills/igapyon-…/SKILL.md` の配置と、Codexへのコピーによる導入方法を参照しました。
