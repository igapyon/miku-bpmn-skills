# miku-bpmn-skills

**miku-bpmn** は、miku-daybook の作業記録から繰り返し使える手順を見つけ、Codex と人がその手順に沿って作業するための Agent Skill です。たとえばリリース作業では、Codex が Draft PR を用意し、人がレビューしてマージしたら、Codex がその結果を確認して次の工程に進みます。

AI が間違えたときも、確認済みの作業や人の判断を活かし、必要な工程だけをやり直せることを目指します。[設計思想](docs/process-design.md) に、結果の確かめ方と人に判断を戻す基準をまとめています。

## 既存の Agent Skill に BPMN を組み込む

「miku-bpmn で、既存の skill の保存処理を BPMN 化して。今までと同じ依頼で動くようにして」と頼めます。対象の SKILL.md、参照文書、実装をたどり、既存の呼び出し口に工程を接続します。作業履歴がなくても、現行の仕様と実装から始められます。

たとえば activity 保存では、既存の指示で保存の要否と対象を決め、BPMN が新規作成、更新、競合後の再判断を進めます。移行前後の比較では、保存内容や重複の有無、競合したときに他の更新を保持できるかを確認します。[既存機能への適用手順](skills/igapyon-miku-bpmn/references/skill-integration.md)

daybook への適用で整理した、通常起動からの呼び出し、配布環境での依存解決、書き込み後の再開、既存の承認手順を保つための注意点も、[既存機能への適用手順](skills/igapyon-miku-bpmn/references/skill-integration.md#connect-startup-and-operation-entry-points) にまとめています。

## 導入

作業記録から手順を見つける場合や、実行結果を activity に残す場合は、先に `igapyon-miku-daybook` を Codex に配置します。[miku-daybook の導入手順](https://github.com/igapyon/miku-daybook-skills/blob/devel/README.md#導入)

[GitHub Releases](https://github.com/igapyon/miku-bpmn-skills/releases) から配布 ZIP をダウンロードして展開します。

4桁の例番号を含む旧版から更新する場合は、既存のスキルフォルダをスキル配置先の外へ退避してから、新しいフォルダをコピーします。`rsync -a` で上書きすると、名前が変わった旧ファイルが導入先に残ります。

展開先のルート（ソースから導入する場合はリポジトリのルート）で次を実行します。

```sh
mkdir -p "${CODEX_HOME:-$HOME/.codex}/skills"
rsync -a skills/igapyon-miku-bpmn/ "${CODEX_HOME:-$HOME/.codex}/skills/igapyon-miku-bpmn/"
```

同梱例の一覧取得には Node.js 22 以上を使います。GitHub の Issue や Release を扱う例では、手順に沿って `igapyon-miku-scm` も使用します。

## 使い方

導入後、まず Codex に次のように頼むと、同梱プロセスの名前・概要・適用範囲を確認できます。

> $igapyon-miku-bpmn 同梱例を一覧にして。

保存済みの手順を実行するときは、例の番号、対象、どこまで進めるかを指定します。

> $igapyon-miku-bpmn このリポジトリで P00002 を実行して。今回は配布 ZIP の確認まで。

P00002 は miku-soft の Release 手順です。Codex が版数更新から Draft PR の作成まで進め、利用者が GitHub でマージします。Codex は PR とタグを照合して次の作業ブランチを作り、Release の確認結果を報告します。手動公開の操作は明示的に依頼された場合に案内します。

自分の作業から手順を見つけるには、対象の activity を指定します。

> $igapyon-miku-bpmn この activity から、次回も使える手順を根拠と一緒に示して。

Codex は activity から実際の順序と判断を読み、関連する task から目的と完了条件を補って候補を示します。採用した候補はプロセス定義として保存できます。

## 分割形式

同梱プロセスは BPMN、Markdown、Mermaid を同じ基底名で管理します。自動処理が必要な定義には JavaScript を添えます。
配布 ZIP の展開先で、同梱例を ID で開始できます。

```sh
node skills/igapyon-miku-bpmn/scripts/miku-bpmn.mjs split-run start P00004 --run-dir /tmp/p00004-runs
```

[分割形式と P90013 の実行手順](docs/process-file-format.md) を参照してください。

## 同梱例

<!-- BEGIN GENERATED EXAMPLE LIST -->

| 例 | Process 名 | 概要 | 適用範囲 | Process Mining の題材 |
| --- | --- | --- | --- | --- |
| P00001 | [Agent Skill の新規作成](skills/igapyon-miku-bpmn/examples/bpmn/P00001/P00001-00000.md) | 構想と名前を決め、初稿を作成・レビューし、初回配布に必要な版数管理、ZIP 生成と添付の仕組みを整える。 | 新規 Agent Skill の初回配布準備まで | [miku-bpmn の Agent Skill の立ち上げ](skills/igapyon-miku-bpmn/examples/process-mining/P00001/README.md) |
| P00002 | [miku-soft の GitHub Release](skills/igapyon-miku-bpmn/examples/bpmn/P00002/P00002-00000.md) | 版数を更新してコミットし、push して Draft PR を作成する。PR のマージとタグの参照先を照合し、Release の確認結果を記録して次の作業ブランチを作成する。 | miku-scm の手順を使う miku-soft リポジトリ | [miku-bpmn の GitHub Release](skills/igapyon-miku-bpmn/examples/process-mining/P00002/README.md) |
| P00003 | [Agent Skill やアプリの改善要望を開発チームに伝える](skills/igapyon-miku-bpmn/examples/bpmn/P00003/P00003-00000.md) | 利用時に気づいた改善点を題名と本文にまとめ、送付までの依頼では開発チームへの送付結果を確認する。 | Agent Skill やアプリの利用体験に基づく改善要望。文案の作成まで、または開発チームへの送付確認まで。 | [P00002 の実行報告に関する改善要望](skills/igapyon-miku-bpmn/examples/process-mining/P00003/README.md) |
| P00004 | [仕様を検討する](skills/igapyon-miku-bpmn/examples/bpmn/P00004/P00004-00000.md) | 期待する動作、対象範囲、受け入れ条件、未決事項をまとめた仕様案を返す。 | 新規の機能や既存の動作変更の仕様検討。仕様案の提示まで。 | [実装前の仕様検討](skills/igapyon-miku-bpmn/examples/process-mining/P00004/README.md) |
| P00005 | [修正対応を計画する](skills/igapyon-miku-bpmn/examples/bpmn/P00005/P00005-00000.md) | 課題への対応順を決め、各作業の実行担当、範囲、完了条件を含む計画案を返す。 | 見つかった課題への修正計画。計画案の提示まで。 | [見つかった課題の修正計画](skills/igapyon-miku-bpmn/examples/process-mining/P00005/README.md) |
| P00006 | [レビューする](skills/igapyon-miku-bpmn/examples/bpmn/P00006/P00006-00000.md) | 対象と観点に対応するレビューを行い、指摘、根拠、必要に応じた修正案を返す。 | Markdown 1本または Agent Skill のレビュー。結果の提示まで。修正は別工程。 | [対象と観点を指定するレビュー](skills/igapyon-miku-bpmn/examples/process-mining/P00006/README.md) |
| P00007 | [版数付きソフトウェアをリリースする](skills/igapyon-miku-bpmn/examples/bpmn/P00007/P00007-00000.md) | 版数付きの変更を PR でマージし、タグと公開結果を照合した後、マージ先の最新状態から次の作業ブランチに切り替える。 | miku-soft 以外の、版数・PR・タグでリリースを管理するリポジトリ。次のローカル作業ブランチへの切り替えまで。 | [miku-soft 以外の版数付きリリース](skills/igapyon-miku-bpmn/examples/process-mining/P00007/README.md) |
| P00101 | [同じ目的の GitHub Issue を探して作成または更新する](skills/igapyon-miku-bpmn/examples/bpmn/P00101/P00101-00000.md) | 目的が一致する Issue を探し、承認を受けて既存 Issue を更新するか、新しい Issue を作成する。 | GitHub Issue で追跡する作業 | [miku-bpmn の表示用 BPMN 書き出しの Issue 化](skills/igapyon-miku-bpmn/examples/process-mining/P00101/README.md) |
| P00201 | [同梱外部 Agent Skills を確認し、更新があれば取り込んでリリースする](skills/igapyon-miku-bpmn/examples/bpmn/P00201/P00201-00000.md) | 同梱元を確認し、更新があれば取り込んで配布物を検査し、P00002 でリリースする。 | 外部 Agent Skills を固定コミットで同梱するリポジトリ | [igapyon-agent-skills の同梱外部 Skill の更新](skills/igapyon-miku-bpmn/examples/process-mining/P00201/README.md) |

<!-- END GENERATED EXAMPLE LIST -->

P00002 の実行例には、miku-bpmn v0.5.0 の版数更新、Release 公開の確認、sync pull までの作業があります。P00001 は miku-review の立ち上げで初稿の作成・レビューに使い、その後に行った版数管理と ZIP 添付の準備を手順に取り込みました。P00003 は改善要望の文案が示された事例をもとに定義し、送付経路は今後確認します。P00101 は Issue の新規作成を根拠とし、更新経路は今後確認します。P00201 は同梱更新の実例から定義を起こした段階です。

## 合意した出発点

用語とモデルは [BPMN](https://www.omg.org/spec/BPMN/2.0.2/About-BPMN/) を基準にします。同梱例では、順序と分岐を .bpmn、各工程の操作と完了条件を .md に書き、要素 ID で対応づけます。.mmd の図は .bpmn から生成します。

複数のプロセスを組み合わせる場合は、親プロセスの Call Activity から指定順に呼び出します。人の操作や判断は User Task として扱い、一つずつ、または続けて実施できる操作をまとめて案内します。待機時は次の操作を会話で伝え、再開時は報告された結果を確認します。保存済みプロセスの実行結果を activity に残したい場合は、実行の依頼に「activity に記録して」と添えます。[第0版の振り返り（Issue #10）](https://github.com/igapyon/miku-bpmn-skills/issues/10)

### 後からプロセス発見に使う作業の記録

後から miku-bpmn でプロセス発見の対象にする予定の作業は、開始時から miku-daybook の **Detailed Activity Mode** で記録します。作業の順序や工程間のつながりを後からたどれるよう、意味のある作業のまとまりごとに、使用した入力、実施した操作、判断とその理由、得られた結果、次の工程に渡した成果物を activity に残します。

たとえば miku-scm で行う作業を題材にするなら、開始前に「miku-scm で作業を進めて。後でプロセスを発見できるよう、miku-daybook で activity 記録して」と指定します。

## 今後の検討

旧 Markdown 形式から外部ビューア用の `.bpmn` を書き出す機能は今後の検討事項です。その他の検討項目は [TODO.md](TODO.md#これから決めること) にあります。

## 開発

### miku-daybook-skills との互換性

miku-bpmn の新しいバージョンがリリースされたら、次の miku-bpmn-skills の配布前に取り込みます。リリース ZIP の `miku-bpmn.mjs` をスキルの `scripts/` に配置し、`package.json` の `bpmnRuntime.version` と `bpmnRuntime.sha256` を揃えてから、`npm test` で同梱例と配布 ZIP を確認します。

実行エンジンは [miku-bpmn](https://github.com/igapyon/miku-bpmn) で管理します。Node.js 22 以上で同梱 CLI 0.8.2 を実行します。更新時は配布 ZIP の miku-bpmn.mjs をスキルの scripts/ に配置し、package.json の bpmnRuntime の版と SHA-256 を更新します。src/cli.mjs は旧利用者向けの転送入口です。

`split-run` の引数や応答形式、BPMN の分岐条件や終了時の挙動を変更するときは、daybook の起動・保存への影響を確認してください。既存の呼び出し方との互換性を保ち、互換性を変更する必要がある場合は、miku-daybook-skills 側の対応と適用順を調整してください。

- [SKILL.md](skills/igapyon-miku-bpmn/SKILL.md) がスキル本体です。Codex で使う Agent Skill として配布しています。
- [TODO.md](TODO.md) に初版の残項目を記録します。リポジトリのバージョンは [package.json](package.json) を正本とし、対応するタグは `v<version>` とします。現在のバージョンは `0.8.2`（対応タグ `v0.8.2`）です。
- 開発環境では `npm ci --ignore-scripts` で依存を導入します。配布 ZIP には Node.js で直接実行できる単一の `scripts/miku-bpmn.mjs` を同梱します。
- `npm run build:bundle:zip` で `bundle/igapyon-miku-bpmn-skills-<version>.zip` を作成します。ZIP には `README.md`、`LICENSE`、`TODO.md`、`package.json`、`docs/miku-soft-reference.md`、`docs/process-file-format.md`、`skills/igapyon-miku-bpmn/` が含まれます。`v<version>` の GitHub Release を公開すると、Actions がタグと `package.json` の版を照合して ZIP を作り、Release に添付します。
- `workplace/` はローカルの作業用です。Gitには `workplace/.gitkeep` を登録します。ローカルに配置した `.codex/skills/` と macOS の `.DS_Store` もGitの対象外です。
- [miku-soft の共通開発資料](docs/miku-soft-reference.md) を参照できます。

### 例の番号

例のディレクトリは `P00001` のように P と5桁の番号で表します。同じ例の BPMN 定義は `P00001-00000.md`、Process Mining 資料は `PM00001-00001-scope.md` のように、共通の5桁を使います。ハイフン以降の5桁は各定義や資料の番号です。

一覧には、各例の `-00000.md` と、その `process_mining` が指す発見資料の front matter を使います。定義側の `id` は例の番号、`name` は Process 名、`summary` は手順の概要、`scope` は適用範囲です。`process_mining` は定義ファイルから発見資料への相対パスです。発見資料の `topic` は題材名として一覧に表示され、`summary` は発見の概要として一覧取得スクリプトの JSON に含まれます。各値は二重引用符で囲んだ1行の文字列で書きます。変更後は `npm run update:example-list` で一覧を更新できます。

以前の同梱例では共通番号が4桁でした。旧接頭辞から新接頭辞への対応は `P0001 → P00001`、`P0002 → P00002`、`P0101 → P00101`、`P0201 → P00201` です。Process Mining の `PM` 接頭辞も同じ番号に対応します。過去の実行記録にある Task ID は、この対応で現在の定義と照合できます。

ライセンスは [Apache License 2.0](LICENSE) です。
