<!-- miku-bpmn: markdown-v2 -->
# ZIP の作成と検査 [miku:bpmn:process:P90010-00000]
```miku
endpoint: inspect/count
```
入力: 一時領域、架空のファイル
終点: build / inspect / attach
成果: ZIP 識別子、件数、判定、根拠
## ZIP 作成 [miku:bpmn:task:build]

[miku:ai:compute]

新しい一時領域で作成し、失敗時は停止する。作成時の SHA-256 とパスを返す。
```miku
outputs: {archive_id: string, archive_path: path}
```
## 検査 [miku:bpmn:subProcess:inspect]
### 内容と識別子の照合 [miku:bpmn:task:count]

[miku:ai:compute]

```miku
verify: zip-inspect
outputs:
  decision: string
  reason: string
summary: "{{reason}}"
```
作成時の識別子と照合する。読取失敗・差し替えは hold、空は deny、正の件数は allow。reason に ZIP 名と実測件数または停止理由・再開条件を含める。
## 配布経路 [miku:bpmn:exclusiveGateway:route]
```miku
routes:
  allow: attach
  default: end
```
## 添付を模擬する [miku:bpmn:task:attach]

[miku:ai:compute]

```miku
verify: zip-attach
```
直前に識別子を再照合し、同じ実行の添付記録がなければ模擬添付を記録する。
