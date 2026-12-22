---
name: branch-move-order
description: IssueTree の枝の移動、順番の振り直し、取り消し・やり直し、親リンク再読の変更で、途中失敗と手編集が重なる順序を検証するときに使う。
---

# Home172 候補12　枝の移動と履歴

後から保存された親・順番を失わず、再読した木に各枝が一度ずつ現れることを確かめる。循環すると、ノートが残っていても根から枝を開けなくなる。

製品との対応を確認した同期コミットは `6a61139f2f278583229c433d803fa6f275302493`。初回の実処理と TLA-ts は下記の違反あり。TLC との照合結果は対象の Actions で確認する。

## 再実行

リポジトリのルート、Node 22.23.4、既存の package-lock による npm ci 済みの環境を使う。

- 軽い再現は `bash scripts/branch-move-order/run.sh smoke`。先頭行に一時の証拠ディレクトリを出す。ローカルで TLC 比較・実機・全体 check は回さない。
- 対象パスの PR で `.github/workflows/branch-move-order.yml` が先端を checkout し、Linux Actions 専用の `bash scripts/branch-move-order/run.sh` を実行する。専用 HOME で checker.lock の SHA-512 を npm ci で検証し、TLA-ts (tla 0.0.24) と SHA-256 固定の TLC 1.8.0 を一時導入する。各回同じ Branch.tla と条件別 Branch.cfg を両方に渡す。成果物 branch-move-order の head.txt と PR 先端を照合する。
- status.txt の replay と model を別々に読む。違反は終了値1、検証器の検知漏れ・対応ずれ・比較不能は2。各段階の終了値は完走時の replay.status・model.status と照合する。設定欠落や、例外で記録を残さず終了した段階は2。実処理で違反が出ても残りを実施する。中断や成果物の欠落、smoke だけでは比較合格にしない。通常の Check の実機・単体結果も分けて確認する。
- 実処理は actual.json を route と id で引く。例は `jq '.[] | select(.route=="drop" and .id=="partial-cycle")' actual.json`。operations の reads、callbacks（readCount・before・draft・failed・reload）、manual、shown、result、notices、history、reload の順序を突き合わせる。manual.edit.at は当該 callback 直前、after は失敗した操作の返却後。失敗時の draft は保存されない。
- モデルの各結果は pstack の /statechart で読み、各不変条件の最短反例を人の操作に訳す。model.log と条件別 ts・tlc の result.log、graph.dump、入力を使う。別の実行で初めて出た反例は、その先端で実処理にも同じ待ち位置があるかを確かめる。

## 製品との対応

| 段階 | 参照するコードと境界 |
| --- | --- |
| 計画 | src/move-branch.ts 133–172 の move・drop・undo とキュー、src/core/branch-moves.ts 50–末尾の planMove・planDrop・between、src/core/child-order.ts 52 の insertOrder。R 直下の A と S がともに1、A の下の X が5。X を outdent または R の A の直後へ drop し、X(R,20) → A(R,10) → S(R,30) の実計画を確認する。 |
| Read | src/move-branch.ts 175–202、298–318、src/tree-location.ts 83。全対象の Promise.all が返ってから最初の書き込みに入る。事前読取の途中には手編集しない。移動の確認は order、逆操作は parent と order。 |
| Manual・Write | src/move-branch.ts 336–375 の processFrontMatter 直前に最新値を差し替え、callback が受けた値を記録する。保存拒否は callback 後、永続化前。割込のない callback と保存成否を一遷移にまとめる。移動は成功した先頭部分だけを記録し、1枚以上なら true。失敗対象と振り直し通知も照合する。 |
| 履歴 | src/move-branch.ts 233–255、298–327、src/core/move-history.ts 59–117。undo('undo' または 'redo', shown) は同じファイル順で戻す。途中失敗なら null、履歴消去、失敗通知。非表示のときは履歴を保持する。src/tree-view.ts 670 の shown に相当する集合は再読した木から得る。 |
| 再読 | src/child-writes.ts の RecentChildWrites は計画時に使い、保存後は上書き情報を持たない src/tree-location.ts 46 の readForest と src/core/parent-links.ts 53 の buildForest で組み直す。保存した親、順番、辺、各枝の出現数、孤立・循環、履歴の keys と place を照合する。 |

## 探索範囲と対照

- scripts/branch-move-order/replay.mjs の132通りを2入口で実行する。移動、取り消し、やり直し各1回。各保存の失敗、各 callback 前と各失敗後の3枚それぞれの parent または order 編集、移動中の編集後に次の保存が失敗する順、旧親を付け替える2例を含む。手編集単独で木が壊れたり予定の割込を通らなかったりしたら検査不成立。
- Branch.tla の Init は projection.mjs の10例。正常、2枚目の保存失敗3種、部分保存後の旧親変更・順番変更、移動前の X の順番変更・親変更、逆操作中の A の順番変更2種。各例は固定順で、読取から最後の保存または拒否まで進み、redo の done が終端。初期10、到達118、終端10。size と stack は確定した履歴。最後の callback と後続の履歴・戻り値確定の間には割り込まない。S の親は R 固定で、循環可能なのは A と X だけ。
- model.mjs は不変条件なしで到達集合を全探索し、各条件を独立に検査する。全12変数を実処理2入口の観測から投影し、各条件に初めて違反するまでの最短の全状態列、または違反なしを求める。両エンジンで同じ誤判定や反例の途中打ち切りがあっても検査不成立。復元時も到達集合と全7条件を再実行し、元の結果と照合する。反例で打ち切った dump を到達集合に数えない。
- safe-stop.json は隔離コピーで移動時にも読取値を再確認する対照。A の直前に順番を99に変え、変更しないまま停止したら、X だけの保存・通知・履歴・取り消し・やり直しを照合する。次の S で失敗させる予定だった対照では missed-failure だけが残ることを確かめる。通常検査でこの未到達があれば終了値2。
- check.mjs は esbuild のメモリ上の隔離コピーだけで、部分履歴欠落、消去忘れ、再確認欠落、事前確認と再確認の両方の欠落、自己参照、失敗時の成功返却を注入する。元の正常例、故障検出、restored.json での全再現を確認する。モデルでも再確認欠落、消去忘れ、古い手の適用、誤った成功の4対照と無改変への復帰を確かめる。
- 模擬 Vault は JSON の frontmatter、同名なしの単純リンク、即時に追いつく cache を仮定する。Obsidian の YAML 処理、ファイルシステム、実画面、cache 遅延、複数回の同時編集、保存後の例外、任意の木や履歴長は対象外。既存の単体試験は tests/branch-moves.test.ts と tests/move-history.test.ts を参照する。

## 初回の反例と保守

1. partial-cycle で X だけ保存し A で拒否する。A の親を X にすると R → X → A。取り消しが X の親を A に戻し、成功通知が出ても A と X は循環する。undo-cycle では取り消しの事前読取後の同じ編集でも起こる。
2. before-partial-move-X.md-X.md-order と末尾 parent では、事前読取後の X の99または親 S が R・20 で上書きされる。A の保存は失敗する。履歴の値に手編集が残ってもその時点の保存は失われる。
3. before-move-A.md-A.md-parent では A の新しい親 S は残る一方、履歴の place は R のまま。履歴のずれとディスクの上書きを区別する。

変更時は /maintain-formal-verification-skill を使い、同期点から上記の関数・待ち位置の差分を確認する。到達不能、対照の不発、モデルと実測のずれをまず検証器の問題として調べる。実処理でも起こる違反を期待成功に変更しない。境界・対照を見直し、実装との対応と両エンジンの再確認を終えた場合に限り同期点を進める。
