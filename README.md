# miku-bpmn-skills

うまくいった仕事の進め方を、次回も使える手順に。既存の Agent Skill の複雑な処理を、ひと目でたどれる図に。

miku-bpmn は、人と AI agent が仕事を進める手順を BPMN で表し、その手順に沿って作業するための Agent Skill です。BPMN は、作業の順序、分岐、担当者の判断を図で表すための標準です。

[導入](#導入) ｜ [クイックスタート](#クイックスタート) ｜ [同梱プロセス](#同梱プロセス) ｜ [開発](#開発)

## 既存の Skill を図にして読み解く

処理の流れが `SKILL.md`、参照文書、スクリプトに分かれている場合は、対象の処理を指定してください。AI agent に工程と判断条件を読み取らせ、図にまとめられます。作業履歴が手元になくても始められます。

> この Skill の保存処理を BPMN に整理して、Mermaid 図で見せて。競合したときの戻り先と、その根拠になる指示やコードも示して。今回は解析だけで、元の Skill は変更しないで。

保存処理の簡略例です。

```mermaid
flowchart TD
    A[保存先の状態を読む] --> B{既存の記録があるか}
    B -->|ない| C[新規作成を試みる]
    B -->|ある| D[最新の内容から更新案を作る]
    D --> E[更新を試みる]
    C --> F{書き込み結果}
    E --> F
    F -->|競合| A
    F -->|成功| G[保存内容を照合する]
    F -->|その他のエラー| H[停止して原因を報告する]
```

## 作業記録から、次回の手順を見つける

AI agent は miku-daybook の activity から作業の順序や判断を読み取り、関連する task から目的や完了条件を補います。採用した手順はプロセス定義として保存できます。

> この activity から、次のリリースでも使いたい手順を抽出して。根拠にした記録も教えて。

同じ仕事の Skill と activity があれば、設計と実績を照合できます。

| 読み取るもの | 確認できること |
| --- | --- |
| Skill の指示・参照文書・実装 | どの条件で、どの工程に進む設計か |
| activity と関連する task | 通った経路と、記録に残る判断 |

## 人と AI agent で手順を実行する

人が操作や判断を行う工程は **User Task** で表します。AI agent はその工程で人に操作を案内し、報告された結果を確認して先へ進みます。たとえば `P00002` では、AI agent が Draft PR を用意し、人がレビューしてマージし、AI agent がマージ結果とタグの参照先を照合します。

人の回答を待つ間、CLI を起動しておく必要はありません。CLI は実行状態を保存し、待機中の工程と指示を JSON で返して終了します。翌日でも、同じ実行 ID と保存先を指定すれば、待機中の工程を確認して再開できます。

親プロセスは **Call Activity** で子プロセスを呼び出せます。`P00201` は、同梱する外部 Skill の更新と配布物の検査を経て、リリースを `P00002` に引き継ぎます。

## 既存の Skill に BPMN を組み込む

普段の呼び出し方を保ちながら、必要な部分から導入できます。たとえば保存の要否と対象は既存の指示で決め、新規作成、更新、競合後の再判断を BPMN で進めます。移行前後で、保存内容、重複、競合時に他の更新が残るかを比較します。書き込み後の再開や、従来の承認手順も確認します。

miku-daybook は通常起動と activity 保存に BPMN を使います。組み込み方は [既存機能への適用手順](skills/igapyon-miku-bpmn/references/skill-integration.md) を参照してください。

## 導入

Agent Skill を読み込める AI agent と Node.js 22 以上が必要です。

作業記録から手順を見つける場合や、実行結果を activity に残す場合は、先に `igapyon-miku-daybook` を利用する AI agent のスキル配置先に置きます。[miku-daybook の導入手順](https://github.com/igapyon/miku-daybook-skills/blob/devel/README.md#導入)

[GitHub Releases](https://github.com/igapyon/miku-bpmn-skills/releases) から配布 ZIP をダウンロードして展開します。

4桁の例番号を含む旧版から更新する場合は、既存のスキルフォルダをスキル配置先の外へ退避してから、新しいフォルダをコピーします。`rsync -a` で上書きすると、名前が変わった旧ファイルが導入先に残ります。

以下は Codex への配置例です。展開先のルート（ソースから導入する場合はリポジトリのルート）で実行します。他の AI agent では、その環境のスキル配置先にコピーしてください。

```sh
mkdir -p "${CODEX_HOME:-$HOME/.codex}/skills"
rsync -a skills/igapyon-miku-bpmn/ "${CODEX_HOME:-$HOME/.codex}/skills/igapyon-miku-bpmn/"
```

同梱例の一覧取得には Node.js 22 以上を使います。GitHub の Issue や Release を扱う例では、手順に沿って `igapyon-miku-scm` も使用します。

### 同梱 CLI の動作確認環境

miku-bpmn 本体では、macOS 上で OpenAI Codex（GPT-6 Luna、Medium）と Anthropic Claude Code（Haiku 5.5、Medium）から CLI の動作を確認しています。Sonnet 5.6 の試験では Codex が CLI を操作し、Claude Code の Sonnet に工程の判断を依頼しました。Low を指定した際の実効値は未確認です。

[miku-bpmn 本体の動作環境](https://github.com/igapyon/miku-bpmn/blob/v0.8.8/README.md#動作環境)

## クイックスタート

**同梱例を確認する**

> $igapyon-miku-bpmn 同梱例を一覧にして。各例の目的と、どこまで作業するかを教えて。

**身近な Skill の流れを図にする**

> $igapyon-miku-bpmn ./skills/my-skill の SKILL.md、参照文書、スクリプトを読み、通常の依頼から完了までを BPMN に整理して、Mermaid 図で見せて。人の判断が必要な箇所と失敗時の戻り先を示して。対象の Skill は変更しないで。

**保存済みの手順を実行する**

> $igapyon-miku-bpmn P00004 を実行して。ファイル保存時に競合したら利用者に知らせる機能について、仕様案をまとめて。

リリース作業では、対象と今回の終了地点を指定します。手動公開の案内が必要な場合は、その旨も明示してください。

> $igapyon-miku-bpmn このリポジトリで P00002 を実行して。今回は配布 ZIP の確認まで。

## 分割形式

ランタイムは BPMN XML を読み、工程の結果を受け取るたびに分岐条件を評価します。同じ基底名の Markdown から工程 ID に対応する指示や回答形式を取り出し、AI agent に渡します。Service Task の自動処理は JavaScript に定義し、Mermaid 図は BPMN から生成します。
配布 ZIP の展開先で、同梱例を ID で開始できます。

```sh
node skills/igapyon-miku-bpmn/scripts/miku-bpmn.mjs split-run start P00004 --run-dir /tmp/p00004-runs
```

`--run-dir` は実行状態の保存先です。再開するには、開始時に返る `runId` と保存先を控え、`split-run next RUN_ID --run-dir DIR` で現在の工程を確認します。回答を返すときは、その出力にある `next.responseId` を使います。

[分割形式と P90013 の実行手順](skills/igapyon-miku-bpmn/references/process-file-format.md) を参照してください。

## 同梱プロセス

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

## プロセスの定義と作業記録

用語とモデルは [BPMN](https://www.omg.org/spec/BPMN/2.0.2/About-BPMN/) を基準にします。同梱例では、順序と分岐を .bpmn、各工程の操作と完了条件を .md に書き、要素 ID で対応づけます。.mmd の図は .bpmn から生成します。

複数のプロセスを組み合わせる場合は、親プロセスの Call Activity から指定順に呼び出します。人の操作や判断は User Task として扱い、一つずつ、または続けて実施できる操作をまとめて案内します。待機時は次の操作を会話で伝え、再開時は報告された結果を確認します。保存済みプロセスの実行結果を activity に残したい場合は、実行の依頼に「activity に記録して」と添えます。[第0版の振り返り（Issue #10）](https://github.com/igapyon/miku-bpmn-skills/issues/10)

### 作業記録を次回に活かす

後から miku-bpmn でプロセス発見の対象にする予定の作業は、開始時から miku-daybook の **Detailed Activity Mode** で記録します。作業の順序や工程間のつながりを後からたどれるよう、意味のある作業のまとまりごとに、使用した入力、実施した操作、判断とその理由、得られた結果、次の工程に渡した成果物を activity に残します。

たとえば miku-scm で行う作業を題材にするなら、開始前に「miku-scm で作業を進めて。後でプロセスを発見できるよう、miku-daybook で activity 記録して」と指定します。

## 今後の検討

HTML ビューアの試作は独立した miku-bpmn リポジトリで扱っています。旧 Markdown 形式から外部ビューア用の `.bpmn` を書き出す機能は今後の検討事項です。その他の検討項目は [TODO.md](TODO.md#これから決めること) にあります。

## 開発

### miku-daybook-skills との互換性

miku-bpmn の新しいバージョンがリリースされたら、次の miku-bpmn-skills の配布前に取り込みます。リリース ZIP の `miku-bpmn.mjs` をスキルの `scripts/` に配置し、`package.json` の `bpmnRuntime.version` と `bpmnRuntime.sha256` を揃えます。[分割形式の仕様](skills/igapyon-miku-bpmn/references/process-file-format.md) にも、[miku-bpmn 本体の正本](https://github.com/igapyon/miku-bpmn/blob/devel/docs/process-file-format.md) の変更を反映します。その後、`npm test` で同梱例を検査し、配布 ZIP を作成して、展開後の内容と動作を確認します。

実行エンジンは [miku-bpmn](https://github.com/igapyon/miku-bpmn) で管理します。Node.js 22 以上で同梱 CLI 0.8.8 を実行します。daybook は自身に同梱された CLI を使います。

`split-run` の引数や応答形式、BPMN の分岐条件や終了時の挙動を変更するときは、daybook の起動・保存への影響を確認してください。既存の呼び出し方との互換性を保ち、互換性を変更する必要がある場合は、miku-daybook-skills 側の対応と適用順を調整してください。

- [SKILL.md](skills/igapyon-miku-bpmn/SKILL.md) がスキル本体です。AI agent で使う Agent Skill として配布しています。
- [TODO.md](TODO.md) に初版の残項目を記録します。リポジトリのバージョンは [package.json](package.json) を正本とし、対応するタグは `v<version>` とします。現在のバージョンは `0.8.8`（対応タグ `v0.8.8`）です。
- 開発環境では `npm ci --ignore-scripts` で依存を導入します。配布 ZIP には Node.js で直接実行できる単一の `scripts/miku-bpmn.mjs` を同梱します。
- `npm run build:bundle:zip` で `bundle/igapyon-miku-bpmn-skills-<version>.zip` を作成します。ZIP には `README.md`、`LICENSE`、`TODO.md`、`package.json`、`docs/miku-soft-reference.md`、`skills/igapyon-miku-bpmn/` が含まれます。`v<version>` の GitHub Release を公開すると、Actions がタグと `package.json` の版を照合して ZIP を作り、Release に添付します。
- `workplace/` はローカルの作業用です。Gitには `workplace/.gitkeep` を登録します。ローカルに配置した `.codex/skills/` と macOS の `.DS_Store` もGitの対象外です。
- [miku-soft の共通開発資料](docs/miku-soft-reference.md) を参照できます。

### 例の番号

例のディレクトリは `P00001` のように P と5桁の番号で表します。同じ例の BPMN 定義は `P00001-00000.md`、Process Mining 資料は `PM00001-00001-scope.md` のように、共通の5桁を使います。ハイフン以降の5桁は各定義や資料の番号です。

一覧には、各例の `-00000.md` と、その `process_mining` が指す発見資料の front matter を使います。定義側の `id` は例の番号、`name` は Process 名、`summary` は手順の概要、`scope` は適用範囲です。`process_mining` は定義ファイルから発見資料への相対パスです。発見資料の `topic` は題材名として一覧に表示され、`summary` は発見の概要として一覧取得スクリプトの JSON に含まれます。各値は二重引用符で囲んだ1行の文字列で書きます。変更後は `npm run update:example-list` で一覧を更新できます。

以前の同梱例では共通番号が4桁でした。旧接頭辞から新接頭辞への対応は `P0001 → P00001`、`P0002 → P00002`、`P0101 → P00101`、`P0201 → P00201` です。Process Mining の `PM` 接頭辞も同じ番号に対応します。過去の実行記録にある Task ID は、この対応で現在の定義と照合できます。

ライセンスは [Apache License 2.0](LICENSE) です。
