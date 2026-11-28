# PM0101-00002 — 操作と根拠

A01 に記録された手順を、利用者の依頼から登録確認までたどります。Agent Skill を使った工程の正式名は `igapyon-miku-scm` です。

| ID | 種別と主体 | 入力・判断・結果 |
| --- | --- | --- |
| E01 | 実績・利用者の依頼 | 表示用 BPMN ファイルの書き出しを Issue で追跡したい。同じ目的の Issue があれば更新し、なければ新規作成する。 |
| E02 | 実績・AI の照会 | `github.issue.read` に `igapyon/miku-bpmn-skills` と open・closed の一覧指定を渡した。#10 が1件返り、Issue 番号を指定して本文とコメントも確認した。一覧の run ID は `20261128122724391-b61c36cd-7c9c-40dc-8b8c-442449fc6e94`、#10 の照会は `20261128122733631-14118b52-1be0-4eea-a265-e41a52e331ba`。 |
| E03 | 実績・AI の判断 | [#10](https://github.com/igapyon/miku-bpmn-skills/issues/10) は外部ツールで閲覧する構想を述べていた。書き出し実装を追跡する Issue は見つからず、#10 を背景として参照する新規作成を選んだ。 |
| E04 | 実績・AI の文案作成 | ローカル作業先と `igapyon/miku-bpmn-skills` を `writing.issue.prepare` に渡し、リポジトリ資料とラベル一覧から題名・本文を作成した。BPMN-DI の生成と P00001 での表示確認を記載し、既存の `enhancement` を選んだ。run ID は `20261128122739427-4c71bc95-f4de-4132-9d3a-7645a7140465`。 |
| E05 | 実績・AI の事前確認 | `github.issue.create.preflight` に対象リポジトリ・下書き・`enhancement` を渡し、レビューに使う handoff を得た。run ID は `20261128122807975-8d568471-1263-4df4-a35c-1efcf0944b47`。 |
| E06 | 実績・AI のレビュー提示 | E05 の handoff を `github.issue.handoff.review` に渡し、作成先、題名、本文の全文、ラベル、親 Issue の有無を提示して待機した。run ID は `20261128122813229-6b070f73-8811-40fd-b0ea-b84380374a00`。 |
| E07 | 実績・利用者の回答 | 提示後の別メッセージで `approve` と回答した。 |
| E08 | 実績・AI の適用と結果確認 | `github.issue.handoff.apply` にレビュー済み handoff、レビューの SHA-256、承認文字列を渡した。作成と照会を経て [#14](https://github.com/igapyon/miku-bpmn-skills/issues/14) の URL と `enhancement` を確認した。run ID は `20261128122902713-a0470f5a-8b8b-449e-b08d-ed6283a9ce21`。 |

更新するという条件は E01 に含まれます。今回の照会結果からは更新対象が見つからなかったため、E04 以降は新規作成の実績です。

[P00101 の案内に戻る](README.md) · [次へ — Process 候補の発見](PM0101-00003-discover.md)
