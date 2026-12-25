# 英語と日本語の両方で使う

- 状態: 合意
- 版: v3
- 接頭辞: LANG
- 関わる仕様: spec-review.md, impl-gate.md

## 目的

英語を話す人も日本語を話す人も、dev-rules を自分の言葉で使えるようにする。リポジトリごとに言語を 1 つ決めると、フックと CI のメッセージ、Claude に渡す規約、AI レビューの指摘がその言語になる。仕様は英語の書式でも日本語の書式でも書ける。

## 業務ルール

### 言語の設定

- `.dev-rules.json` の `"lang"` で言語を決める。値は `"en"` か `"ja"`。書かなければ `"en"`。
- ほかの値は設定の誤りとして扱い、今の設定の誤りと同じく、直すまで commit、push、PR の作成とマージを止める。この時のメッセージは英語で出す（言語が決まらないため）。
- 準備のないリポジトリや git でないフォルダでは `"en"` として扱う。
- 言語は人ごとではなくリポジトリごとに 1 つ。

### 言語で変わるもの

- Claude Code のフックが出す理由とお知らせ（会話の始めのお知らせ、操作を止める理由）。
- CI の「PR の規約」「仕様の規約」が出すメッセージと、手元の spec-check の出力。
- 仕様の整合チェック（AI）の PR コメントの見出しと定型文、AI に書かせる指摘の言語。
- 手元の仕様のレビュー（`--local`）の表示と、全体レビューの定期実行が立てる issue、spec/ のブランチの push を止める lefthook のメッセージ（spec-review.md）。
- 実装の開始条件の関門がフックと CI で出すメッセージと、仕様の PR のマージ後に CI が issue に書くコメント（impl-gate.md）。
- 会話の始めに Claude に渡す規約: `"en"` は rules.md（仕様ファーストなら rules-spec.md も）、`"ja"` は rules.ja.md（rules-spec.ja.md も）。規約に差し込む仕様の場所は、`"en"` は「, 」、`"ja"` は「、」でつなぐ。

### 言語で変わらないもの

- CI のジョブ名。言語によらず英語にする: 「0 PR rules」「0 Spec rules」「1 Spec consistency (AI)」「Rerun spec consistency」「Full spec review (AI)」（全体レビューの定期実行、spec-review.md）、「0 Implementation gate」「Spec merged notice」（impl-gate.md）。
- `/spec-dismiss`、ブランチの種類（feat、spec など）、`Closes #番号`、`Refs #番号`。
- 全体レビューの定期実行が issue に付けるラベル `spec-conflict`、判断を頼むための push の環境変数 `DEV_RULES_SPEC_DECISION`、レビューの結果の値（PASS・FAIL・NEEDS_DECISION・INCONCLUSIVE・ERROR）、修正案の分類（AUTO_FIX・APPROVAL_REQUIRED・DECISION_REQUIRED）（spec-review.md）。

### 仕様の書式

- 仕様の書式の言葉は、英語の組と日本語の組の両方を、`"lang"` に関係なく受け付ける。

| 日本語 | 英語 |
| --- | --- |
| `- 状態:` 草案・合意・実装済み | `- Status:` Draft・Agreed・Implemented |
| `- 版:` | `- Version:` |
| `- 接頭辞:` | `- Prefix:` |
| `- 関わる仕様:`（ない時は なし） | `- Related specs:`（ない時は None） |
| `## 受け入れ条件` | `## Acceptance criteria` |
| `## テストデータ` | `## Test data` |
| `## 非機能の条件` | `## Non-functional requirements` |
| 表の列 ID・種別・前提条件・操作・期待結果・テスト | ID・Kind・Precondition・Action・Expected result・Test |
| 種別 正常・異常・境界値・権限 | Normal・Error・Boundary・Permission |
| テスト E2E・API・単体・手動 | E2E・API・Unit・Manual |
| `影響なし: ファイル名 理由` | `No impact: file-name reason` |
| `矛盾の確認: #issue番号 理由`（実装の PR の本文。確かめる関門と受け入れ条件は impl-gate.md） | `Conflict acknowledged: #number reason` |
| `再評価: ファイル名 版`（実装の PR の本文。確かめる関門と受け入れ条件は impl-gate.md） | `Re-evaluated: file-name version` |
| `実装を変えない: #issue番号 理由`（仕様の PR の変更メモ。確かめる CI のジョブと受け入れ条件は impl-gate.md） | `Implementation unchanged: #number reason` |

- 1 つの仕様は 1 つの組で書く。仕様の組は `- 状態:` か `- Status:` のどちらがあるかで決まり、ほかの言葉がその組と違えば書式の誤りにする。どちらもなければ、今の「状態がない」誤りと同じに扱う。両方あれば、組が混ざっているという書式の誤りにする。
- 状態の移り変わりは意味で比べる。実装の PR で変えてよいのは、合意から実装済み（Agreed から Implemented）だけ。仕様の組を日本語から英語に変えるのは仕様の書き換えなので、仕様の PR で行う。
- 「影響なし」と「No impact」、「矛盾の確認」と「Conflict acknowledged」、「再評価」と「Re-evaluated」、「実装を変えない」と「Implementation unchanged」は、どちらの言語のリポジトリでも受け付ける。「影響なし」と「実装を変えない」を書く場所は仕様の PR の変更メモ（spec-review.md）、「矛盾の確認」と「再評価」を書く場所は実装の PR の本文（impl-gate.md）。
- 仕様の置き場所にある `名前.ja.md` のような翻訳（ファイル名が `.英小文字2字.md` で終わるもの）は仕様として扱わない。書式の確認も、受け入れ条件とテストの突き合わせもしない。仕様の PR で変えてよい文書には含まれる。AI レビューには渡さない。
- 雛形は英語の `_template.md` と日本語の `_template.ja.md` を用意する。

### 準備（/dev-rules:init）

- 準備の時に人に言語を聞き、`"lang"` を書く。AGENTS.md と仕様の雛形は、その言語のものを置く（日本語なら `AGENTS.ja.md` と `_template.ja.md` を元の名前で置く）。

### 今のリポジトリへの影響

- `"lang"` のないリポジトリは、この変更のリリース後にメッセージが英語になる。日本語のままにするリポジトリには `"lang": "ja"` を足す。リリースの PR の本文にこのことを書く。
- dev-rules 自身は `"en"` にする。

## 受け入れ条件

| ID      | 種別   | 前提条件 | 操作 | 期待結果 | テスト |
| ------- | ------ | -------- | ---- | -------- | ------ |
| LANG-01 | 正常   | `"lang": "ja"` のリポジトリ | `develop` の上で Claude が commit する | 日本語の理由で止まる | 単体 |
| LANG-02 | 正常   | `"lang"` のないリポジトリ | `develop` の上で Claude が commit する | 英語の理由で止まる | 単体 |
| LANG-03 | 異常   | `"lang": "fr"` のリポジトリ | 設定を読む | `en` か `ja` にするよう英語で知らせる設定の誤りになり、直すまで commit、push、PR の作成とマージが止まる | 単体 |
| LANG-04 | 正常   | `"lang": "en"` のリポジトリ | 会話を始める | rules.md の英語の規約が渡り、仕様ファーストなら仕様の場所が「, 」でつながる | 単体 |
| LANG-05 | 正常   | `"lang": "ja"` で仕様ファーストのリポジトリ | 会話を始める | rules.ja.md と rules-spec.ja.md の日本語の規約が渡り、仕様の場所が「、」でつながる | 単体 |
| LANG-06 | 正常   | 英語の組だけで書いた仕様 | 書式を確かめる | 誤りなしで読め、状態・版・接頭辞・関わる仕様・受け入れ条件の行が日本語の組と同じに取れる | 単体 |
| LANG-07 | 正常   | `"lang": "en"` のリポジトリにある、日本語の組で書いた仕様 | 書式を確かめる | 誤りなし | 単体 |
| LANG-08 | 異常   | `- Status:` を使い、`## 受け入れ条件` を見出しにした仕様 | 書式を確かめる | 組が混ざっているという誤り | 単体 |
| LANG-09 | 正常   | 英語の組の仕様が Agreed | 実装の PR で Implemented にする | 通る | 単体 |
| LANG-10 | 異常   | 日本語の組で 合意 の仕様 | 実装の PR で、中身を変えずに英語の組に書き直す | 実装の PR では仕様を書き換えられないという誤り | 単体 |
| LANG-11 | 正常   | 仕様の置き場所に `booking.md` と `booking.ja.md` | 書式と、受け入れ条件とテストの突き合わせを確かめる | `booking.ja.md` は確かめず、ID の重複も出ない | 単体 |
| LANG-12 | 正常   | `"lang": "ja"` のリポジトリの仕様の PR で、関わる仕様を直していない | 変更メモ（仕様の置き場所の下の `changes/<issue番号>.md`。spec-review.md）に `No impact: other.md reason` を書く | 通る | 単体 |
| LANG-13 | 正常   | `"lang": "en"` のリポジトリの仕様の PR | 仕様の整合チェックを走らせる | AI への指示が英語で書くよう求め、PR コメントの見出しが英語 | 単体 |
| LANG-14 | 権限   | `"lang": "en"` のリポジトリの仕様の PR に指摘が残っている | 管理者でない人が `/spec-dismiss F1 理由` とコメントする | 言語によらず数えず、指摘は残る | 単体 |
| LANG-15 | 正常   | 準備のないリポジトリ | `/dev-rules:init` を実行する | 言語を聞かれ、選んだ言語の `"lang"`、AGENTS.md、仕様の雛形が置かれる | 手動 |
| LANG-16 | 正常 | `"lang": "ja"` のリポジトリの spec/ のブランチ | 手元の仕様のレビュー（`--local`）を走らせる | 指摘と定型文が日本語で、結果の値（PASS など）と修正案の分類（AUTO_FIX など）は英語のまま | 単体 |
| LANG-17 | 正常 | `"lang": "ja"` のリポジトリ | 全体レビューの定期実行が issue を立てる | issue の見出しと指摘が日本語で、ラベルは `spec-conflict` のまま | 単体 |
| LANG-18 | 正常 | `"lang": "ja"` のリポジトリの spec/ のブランチで、手元の PASS がない | 人が push する | lefthook が日本語の理由で止める | 単体 |
| LANG-19 | 正常 | `"lang": "en"` のリポジトリで、対象の仕様 booking.md の版が、その仕様の PR がマージされた時の v1 から trunk で v2 に変わった実装の PR | 本文に `再評価: booking.md v2` を書く | 通る | 単体 |
| LANG-20 | 正常 | `"lang": "ja"` のリポジトリ | 仕様の PR がマージされ、CI が issue にコメントする | コメントの見出しと定型文が日本語 | 単体 |
| LANG-21 | 正常 | 仕様の PR で `booking.md` と `booking.ja.md` を変えた | 仕様の規約の確認と仕様の整合チェックを走らせる | `booking.ja.md` の変更は仕様の PR で変えてよい文書として通り、AI レビューに渡す文書の一覧に `booking.ja.md` は入らない | 単体 |
| LANG-22 | 正常 | 準備のないリポジトリか、git でないフォルダ | Claude Code のフックが理由かお知らせを出す | 英語で出る | 単体 |
| LANG-23 | 異常 | `- 状態:` と `- Status:` の両方がある仕様 | 書式を確かめる | 組が混ざっているという誤り | 単体 |
| LANG-24 | 異常 | `- 状態:` も `- Status:` もない仕様 | 書式を確かめる | 状態がないという誤り | 単体 |
| LANG-25 | 正常 | `"lang": "ja"` のリポジトリの feat のブランチで、仕様の PR がまだマージされていない | Claude がコードを編集する／実装の PR で CI が走る | フックの理由と「0 Implementation gate」のメッセージが日本語で、ジョブ名は「0 Implementation gate」のまま | 単体 |
| LANG-26 | 正常 | `"lang": "en"` のリポジトリと `"lang": "ja"` のリポジトリ | `矛盾の確認:` と `Conflict acknowledged:` を実装の PR の本文に、`実装を変えない:` と `Implementation unchanged:` を仕様の PR の変更メモに、それぞれ書く | どちらのリポジトリでも、日本語と英語のどちらの行も受け付ける | 単体 |

## テストデータ

なし

## 非機能の条件

なし

## 対象外

- 英語と日本語のほかの言語。
- 人ごとに言語を変えること。
- すでにある仕様を別の言語の組に書き直すこと。
- `.ja.md` の翻訳が本体とずれていないかを確かめること。
