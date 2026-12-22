# TODO

[READMEの合意した出発点](README.md#合意した出発点) に基づく今回の公開対象は `0.5.8`（タグ `v0.5.8`）です。リポジトリのバージョンは `package.json` を正本とします。

## 次期目標

人が一つの Markdown で手順を書き、AI が実行し、機械が事前に構造と契約を検証できるようにする。宣言付き見出しを BPMN に対応付け、任意の `miku` ブロックに契約を書き、本文で作業と背景を説明する。詳細は開発リポジトリの `docs/process-design-next.md` と `docs/process-implementation-plan.md` にまとめる。

mjs 化では Node.js の ESM を使い、CLI を単一の `.mjs` ファイルにまとめて配布する。静的検証、BPMN XML 生成、AI の実行支援で共通の内部表現を使う。

## これから決めること

- [ ] **BPMN ライブラリの選定を共同で行う。** 対応する BPMN 要素と必要な検証範囲を整理した後、XML 読み書き・検証の移植に入る前に、利用者と AI で既存ライブラリの採用可否と候補を検討する。既存定義の再現性、検出できる誤り、単一 mjs への同梱可否、配布サイズ、ライセンスを比較する。
- [ ] **変換の範囲。** 既存の XML 入り Markdown との互換性を保ち、契約と本文のうち外部の `.bpmn` に保存・復元する範囲を決める。
- [ ] **候補と根拠の出し方。** activityから、作業の順序や判断がどこまで分かれば候補にするか決める。記録された事実、提案、推定をどう示すか決める。
- [ ] **初版で扱うBPMN要素。** Process、Call Activity、User Taskと、必要な分岐などの範囲を決める。標準への適合をどこまでうたうかも確認する。
- [ ] **実行と再開。** プロセス間の入出力、人への質問、回答待ちからの再開で何を記録するか決める。生成AIが直接進める範囲と、補助スクリプトが必要な箇所を見極める。 CLI で実現したいこと、構造別の比較試験、実施計画は開発リポジトリの `docs/p9xxxx-execution-ux.md` にまとめています。
- [ ] **公開 Release の配布 ZIP を確認する。** `v0.5.8` の公開後に確認します。GitHub Actions の実行結果と、Release への配布 ZIP の添付を確認します。

## 初版で確かめること

- [x] **例示の配置を検討する。** P00001 と P00002 のプロセスマイニング例を `process-mining/`、対応する定義を `bpmn/` に配置し、各例と親 Process から相互に参照する。
- [x] **別の題材でプロセス発見を試す。** Release 操作の activity に[同梱の5本のプロンプト](skills/igapyon-miku-bpmn/examples/process-mining/P00001/README.md) を適用した。工程の境界、証拠種別、人の判断、例外の扱いを比較し、`skills/igapyon-miku-bpmn/references/process-mining.md` の初稿にまとめた。
- [x] **P00001 を実際の Skill 作成に使う。** miku-review の初稿作成とレビューを行い、初回配布の準備で得た知見を [P00001](skills/igapyon-miku-bpmn/examples/bpmn/P00001/P00001-00000.md) に反映した。
- [ ] 更新後の P00001 を通しで実行し、初回配布の準備結果を P00002 に引き継げることを確認する。
- [ ] activityから2つの再利用可能な Process を見つけて保存し、利用者が指定した順で呼び出す親の Process を組み立てる。生成AIがその順に実行して人への質問を1回挟んで再開できるかと、利用者が記録を指定した場合に結果を activity に残せるかを確認する。

## 開発メモ

2026-11-27 に `igapyon-miku-soft-developer` の Agent Skills 作成手順を確認しました。共有スキルのローカルソースで対象パスの最終コミットは `f1d798c` でした。Agent Skills 作成手順の内容は導入済みのスキルと一致しました。近い既存例として `miku-daybook-skills` の `skills/igapyon-…/SKILL.md` の配置と、Codexへのコピーによる導入方法を参照しました。
