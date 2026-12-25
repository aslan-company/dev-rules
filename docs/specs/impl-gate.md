# 実装の開始条件

- 状態: 合意
- 版: v1
- 接頭辞: GATE
- 関わる仕様: spec-review.md, language.md

## 目的

実装とテストが、合意済み（マージ済みで、レビューに合格した）の仕様からだけ始まるようにする。仕様を書く Claude が、手元のレビューの指摘を直して合格させ、PR を出すまでを、決まった手順で進められるようにする。

## 業務ルール

### 仕様が必須のブランチ

- 仕様が必須のブランチの種類は `.dev-rules.json` の `spec.requiredFor` で決める。既定は `["feat"]`。
- 必須でない種類（fix、chore など）は、仕様の PR がなくても編集できる。

### 実装の開始（フック）

- 仕様が必須のブランチでは、ブランチ名の issue 番号と同じ番号の仕様の PR（`spec/<issue番号>-` で始まるブランチの PR）が trunk にマージ済みでなければ、guard.mjs がコードの編集（Edit・Write などの道具）とコミットを止め、仕様の PR に戻るよう伝える。
- Claude が仕様の PR をマージするのは、今のとおりフックが止める。

### 実装の PR の確認（CI）

- 仕様が必須のブランチの実装の PR では、CI のジョブ「0 Implementation gate」が次を確かめ、満たさなければ赤にする。
  - ブランチ名の issue 番号と同じ番号の仕様の PR が trunk にマージ済み。
  - その仕様の PR の最後の AI レビューの結果が PASS。

### 仕様が変わった時

- 対象の仕様（仕様の PR で変えた仕様）の版（「- 版:」か「- Version:」）が、その仕様の PR がマージされた時の版から trunk で変わったら、実装の PR の CI が再評価を求める。実装の PR の本文に `再評価: ファイル名 版`（英語の組は `Re-evaluated: file-name version`。どちらの言語のリポジトリでも受け付ける）を書くと通る。書く版は trunk の今の版と同じでなければならない。書いた後で trunk の版がまた変わったら、新しい版で書き直すまで赤になる。これも「0 Implementation gate」が確かめる。

### 矛盾の確認（spec-review.md の全体レビュー）

- `spec-conflict` のラベルの付いた issue が開いている間、その issue に指摘として名前の出た仕様を対象にする実装の PR は、本文に `矛盾の確認: #issue番号 理由`（英語の組は `Conflict acknowledged: #number reason`。どちらの言語のリポジトリでも受け付ける）の行が要る。行は、対象の仕様の名前が指摘に出た、開いている `spec-conflict` の issue ごとに 1 行書く。どれかの issue の行がないか、行に理由がなければ、CI の「0 Implementation gate」が赤になり、その issue の番号と行の書き方を伝える。
- 実装の PR の対象の仕様は、その実装の PR が参照する仕様の PR で変えた仕様。
- 「- 関わる仕様:」でつながるだけの仕様は止めない。
- その `spec-conflict` の issue を `Closes #番号` で閉じる実装の PR には、`矛盾の確認:` は要らない。
- issue が閉じた後は要らない。

### issue の流れ

- 機能の issue では、仕様の PR は `Refs #番号` で出し、issue を閉じない。issue は実装の PR の `Closes #番号` で閉じる。仕様の PR の本文に、`spec-conflict` のラベルのない issue を閉じる `Closes #番号` があれば、CI の「0 Spec rules」が赤にする。
- 例外は `spec-conflict` の issue。実装を変えずに仕様だけを直せば済む時は、仕様を直す仕様の PR の本文に `Closes #番号` を書いて閉じてよい。実装を変えない理由は、その PR の変更メモに `実装を変えない: #issue番号 理由`（英語の組は `Implementation unchanged: #number reason`。どちらの言語のリポジトリでも受け付ける）の行で、閉じる issue ごとに書く（spec-review.md）。閉じる `spec-conflict` の issue のどれかにこの行がないか、行に理由がなければ、CI の「0 Spec rules」が赤にする。理由が妥当かは、仕様の PR をマージする人が判断する。
- 仕様の PR がマージされたら、CI のジョブ「Spec merged notice」が issue にコメントする。中身は、仕様の PR の番号、仕様のファイル、版、その仕様の PR で足したか変えた受け入れ条件の ID（変えていない ID は載せない）。

### skills/spec（仕様を書く手順）

- 仕様を書き、spec-check を通し、手元のレビュー（`--local`）を走らせる。
- AUTO_FIX の修正案は反映して再レビューする。APPROVAL_REQUIRED は案を示して人の承認を待つ。DECISION_REQUIRED は選択肢、比較、推奨を示して人に聞き、決定を変更メモに書く。
- 再レビューは毎回、道具なしの新しいセッションで行う。
- 修正と再レビューは 3 回まで。3 回で指摘が残るか、一度直した指摘がもう一度出たら、止めて人に聞く。
- PASS したら push して仕様の PR を出す。判断を頼むための push は、人に頼む。

## 受け入れ条件

| ID | 種別 | 前提条件 | 操作 | 期待結果 | テスト |
| --- | --- | --- | --- | --- | --- |
| GATE-01 | 正常 | feat のブランチで、ブランチ名の issue 番号と同じ番号の仕様の PR（`spec/<issue番号>-` のブランチ） がマージ済み | Claude がコードを編集する | 編集できる | 単体 |
| GATE-02 | 異常 | feat のブランチで、ブランチ名の issue 番号と同じ番号の仕様の PR（`spec/<issue番号>-` のブランチ） がまだマージされていない | Claude がコードを編集するか、コミットする | フックが止め、仕様の PR に戻るよう伝える | 単体 |
| GATE-03 | 正常 | chore のブランチで、仕様の PR がない | Claude がコードを編集する | 編集できる | 単体 |
| GATE-04 | 異常 | feat のブランチの実装の PR で、ブランチ名の issue 番号と同じ番号のマージ済みの仕様の PR（`spec/<issue番号>-` のブランチ） がない | CI が走る | 赤になり、理由を出す | 単体 |
| GATE-05 | 異常 | ブランチ名の issue 番号と同じ番号の仕様の PR（`spec/<issue番号>-` のブランチ）の最後のレビューが PASS でない | CI が走る | 赤になり、理由を出す | 単体 |
| GATE-06 | 境界値 | 対象の仕様の版が、その仕様の PR がマージされた時の版から trunk で変わり、PR の本文に再評価の記述がない | CI が走る | 赤になり、再評価を求める | 単体 |
| GATE-07 | 権限 | 仕様の PR | Claude がマージしようとする | フックが止める | 単体 |
| GATE-08 | 異常 | 修正と再レビューを 3 回繰り返しても指摘が残る、または一度直した指摘がもう一度出る | skills/spec で仕様を直す | 止まり、人に聞く | 手動 |
| GATE-09 | 正常 | 仕様の PR がマージされた | CI が走る | issue に仕様の PR の番号、ファイル、版、その仕様の PR で足したか変えた受け入れ条件の ID だけをコメントする | 単体 |
| GATE-10 | 異常 | `spec-conflict` の issue が開いていて、指摘に仕様 A の名前がある | A を対象にする実装の PR を、本文に `矛盾の確認:` なしで出す | CI が赤になり、issue の番号と書き方を伝える | 単体 |
| GATE-11 | 正常 | GATE-10 と同じ | 本文に `矛盾の確認: #番号 理由` か `Conflict acknowledged: #number reason` を書く | 通る | 単体 |
| GATE-12 | 正常 | GATE-10 と同じ | 本文に `Closes #その issue の番号` を書いた実装の PR を出す | `矛盾の確認:` がなくても通る | 単体 |
| GATE-13 | 正常 | `spec-conflict` の issue が閉じている | A を対象にする実装の PR を出す | `矛盾の確認:` がなくても通る | 単体 |
| GATE-14 | 正常 | `spec-conflict` の issue が開いていて、指摘に名前があるのは A だけ。B の「- 関わる仕様:」に A がある | B を対象にする実装の PR を出す | `矛盾の確認:` がなくても通る | 単体 |
| GATE-15 | 正常 | `spec-conflict` の issue が開いていて、仕様だけを直せば済む。変更メモに `実装を変えない: #その issue の番号 理由` か `Implementation unchanged: #その issue の番号 reason` がある | 本文に `Closes #その issue の番号` を書いた仕様の PR を出す | 「0 Spec rules」が通る | 単体 |
| GATE-16 | 正常 | 対象の仕様 booking.md の版が、その仕様の PR がマージされた時の v1 から trunk で v2 に変わった | PR の本文に `再評価: booking.md v2` か `Re-evaluated: booking.md v2` を書く | 通る | 単体 |
| GATE-17 | 異常 | PR の本文に `再評価: booking.md v2` があり、その後 booking.md の版が trunk で v3 に変わった | CI が走る | 赤になり、v3 で再評価を求める | 単体 |
| GATE-18 | 異常 | feat のブランチで、GitHub に問い合わせられないか、15 秒以内に答えが返らない | Claude がコードを編集する | フックが理由を添えて止める | 単体 |
| GATE-19 | 異常 | `spec-conflict` のラベルのない機能の issue #12 | 本文に `Closes #12` を書いた仕様の PR を出す | 「0 Spec rules」が赤になり、`Refs #12` にするよう伝える | 単体 |
| GATE-20 | 異常 | `.dev-rules.json` の `spec.requiredFor` が `["feat", "fix"]` で、fix のブランチの issue 番号と同じ番号の仕様の PR がまだマージされていない | Claude がコードを編集する | フックが止め、仕様の PR に戻るよう伝える | 単体 |
| GATE-21 | 正常 | 手元のレビューが AUTO_FIX と APPROVAL_REQUIRED と DECISION_REQUIRED を 1 件ずつ返した | skills/spec で仕様を直す | AUTO_FIX は反映して道具なしの新しいセッションで再レビューし、APPROVAL_REQUIRED は案を示して人の承認を待ち、DECISION_REQUIRED は選択肢、比較、推奨を示して人に聞き、決定を変更メモに書く | 手動 |
| GATE-22 | 正常 | chore のブランチの実装の PR で、仕様の PR がない | CI が走る | 「0 Implementation gate」は仕様の PR を求めずに通る | 単体 |
| GATE-23 | 異常 | `spec-conflict` の issue #12 が開いていて、変更メモに `実装を変えない: #12 理由` も `Implementation unchanged: #12 reason` もないか、行はあるが理由がない | 本文に `Closes #12` を書いた仕様の PR を出す | 「0 Spec rules」が赤になり、issue の番号と行の書き方を伝える | 単体 |
| GATE-24 | 異常 | `spec-conflict` の issue #12 と #13 が開いていて、変更メモに `実装を変えない: #12 理由` だけがある | 本文に `Closes #12` と `Closes #13` を書いた仕様の PR を出す | 「0 Spec rules」が赤になり、#13 の行がないことを伝える | 単体 |
| GATE-25 | 正常 | 手元のレビューが PASS した、または判断を頼むための push が要る | skills/spec で仕様を直す | PASS なら push して仕様の PR を出す。判断を頼むための push が要る時は、自分で push せず人に頼む | 手動 |
| GATE-26 | 異常 | `spec-conflict` の issue #12 と #13 が開いていて、どちらの指摘にも仕様 A の名前がある | A を対象にする実装の PR を、本文に `矛盾の確認: #12 理由` だけを書いて出す | 「0 Implementation gate」が赤になり、#13 の行がないことと書き方を伝える | 単体 |
| GATE-27 | 異常 | `spec-conflict` の issue #12 が開いていて、指摘に仕様 A の名前がある | A を対象にする実装の PR を、本文に理由のない `矛盾の確認: #12` か `Conflict acknowledged: #12` を書いて出す | 「0 Implementation gate」が赤になり、#12 の行に理由が要ることと書き方を伝える | 単体 |

## テストデータ

- 単体のテストは GitHub を呼ばず、仕様の PR の検索とレビューの結果を固定した値で差し替える。

## 非機能の条件

- フックの確認は 15 秒以内に終わる。GitHub に問い合わせられない時と、15 秒以内に答えが返らない時は、理由を添えて止める。

## 対象外

- 承認の状態と実装の状況の分離（P1）。
- JUnit のレポートによる Red と Green の確認（P1）。
