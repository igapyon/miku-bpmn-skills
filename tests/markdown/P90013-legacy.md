<!-- miku-bpmn: markdown-v1 -->
# 模擬の版数更新 [process P90013-00000]

入力版数: current

```miku
inputs: {current: string}
```

## 最初の版数を提案 [task Propose]

現在値を基に次の版数と理由を提示します。

```miku
outputs: {proposed: string, reason: string}
```

## 最初の確認 [user Review]

提案を確認して approve、revise、cancel のいずれかを返します。

```miku
outputs: {decision: string}
```

## 最初の回答を進行値にする [task SelectRoute]

確認された回答を次の経路に渡します。

```miku
outputs: {decision: string}
same_as: {decision: Review.decision}
```

## 最初の回答 [gateway Route]

遷移: approve -> WriteFirst
遷移: revise -> ProposeAgain
遷移: cancel -> end
遷移: default -> end

## 初回の模擬更新 [task WriteFirst]

承認済みの提案を模擬結果として返します。

```miku
outputs: {version: string, decision: string}
same_as: {version: Propose.proposed}
```

## 初回承認後の終了 [gateway FinishApproved]

遷移: done -> end
遷移: default -> end

## 再提案 [task ProposeAgain]

一度の再検討に対する修正案と理由を提示します。

```miku
outputs: {proposed: string, reason: string}
```

## 再提案の確認 [user ReviewAgain]

修正案を確認して approve、revise、cancel のいずれかを返します。

```miku
outputs: {decision: string}
```

## 再提案の回答を進行値にする [task SelectRouteAgain]

確認された回答を次の経路に渡します。

```miku
outputs: {decision: string}
same_as: {decision: ReviewAgain.decision}
```

## 再提案への回答 [gateway RouteAgain]

遷移: approve -> WriteAgain
遷移: revise -> end
遷移: cancel -> end
遷移: default -> end

## 再提案の模擬更新 [task WriteAgain]

承認済みの修正案を模擬結果として返します。

```miku
outputs: {version: string}
same_as: {version: ProposeAgain.proposed}
```
