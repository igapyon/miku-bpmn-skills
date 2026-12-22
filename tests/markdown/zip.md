<!-- miku-bpmn: markdown-v1 -->
# ZIP の作成と検査 [process P90010-00000]
入力: 一時領域、架空のファイル
終点: build / inspect / attach
成果: ZIP 識別子、件数、判定、根拠
## ZIP 作成 [task build]
## 検査 [subprocess inspect]
### 内容と識別子の照合 [task count]
```miku
outputs:
  file_count: integer
summary: "{{file_count}} 件を確認しました。"
```
## 配布経路 [gateway route]
遷移: 可かつ模擬添付までを依頼 -> attach
遷移: default -> end
## 添付を模擬する [task attach]
