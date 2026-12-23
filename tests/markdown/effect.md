<!-- miku-bpmn: markdown-v2 -->
# 外部操作の復旧試験 [miku:bpmn:process:P90012-00000]

## 作業記録を作成する [miku:bpmn:task:write]
一時領域に実行 ID を記録する。再開時は同じ ID の記録が存在するか照合する。

```miku
effect: external
outputs: {receipt: string}
```
