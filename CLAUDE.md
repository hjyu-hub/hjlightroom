# 나만의 현상소 — 개발 노트 (다음 작업자는 이 파일만 먼저 읽을 것)

라이트룸 XMP 프리셋을 쓰는 모바일 우선 사진 보정 웹앱. **원본은 GitHub 저장소 `hjyu-hub/hjlightroom`**(main).
- 본 주소(독립 PWA): https://hjyu-hub.github.io/hjlightroom/ — GitHub Pages가 main 브랜치 `docs/`를 그대로 배포(빌드 결과를 커밋).
- 예비(예전) 주소: Claude 아티팩트 https://claude.ai/artifact/Q3W57sdXKuGjPS7Rjkqqs4 (capabilities: db, user, downloads) — `dist/index.html`로 게시. 사용자는 독립 주소로 옮기는 중.
- 사용자: 한국어, 비개발자. 아이폰 사파리가 주 환경, 아이패드·맥북도 사용. **토큰 절약 요청** → 아래 절차를 따를 것.

## 작업 절차 (토큰 절약)
1. 저장소를 클론해서 작업(소스·테스트·모델 모두 들어 있음). 모델 원본(onnx)·ort 패키지는 저장소에 없음 — 필요 없음(`docs/models`의 12MB 조각이 정본).
2. 파일 전체를 다시 읽지 말 것. `grep -n`으로 위치만 찾고, 고칠 때는 `python3 -I` 한 번에 `(찾을 문자열, 바꿀 문자열)` 목록으로 패치(assert 포함).
   Bash 한 줄에 heredoc 파이썬과 다른 명령을 길게 섞으면 안전 검사에 막힐 수 있다 → 패치와 빌드/테스트는 나눠 실행.
3. 빌드 `bash build.sh` → `dist/index.html`(아티팩트용), `dist/preview.html`(로컬 확인용), `docs/index.html`(독립 PWA: 완전한 HTML+`pwa/`의 manifest·sw.js·아이콘 복사). 처음엔 `docs/models`를 `dist/`로 복사함.
4. 검사: `cd dist && python3 -m http.server 8765 &` 후 `node test/smoke.js` (5개 화면 크기, 결과 5줄). LUT·화각·해상도는 `node test/lutfocal.js`(test/big48.jpg·warm.cube 필요: PIL로 8064×6048 JPEG에 EXIF FocalLengthIn35mmFilm=24, 17³ .cube). AI·보관함을 건드렸으면 `node test/ai.js`(결과 1줄, test/photo.jpg 필요 — 없으면 아무 풍경 JPG). 프리셋 XMP 확인은 `node test/look.js 파일.xmp 사진.jpg`(전후 PNG). 화면이 바뀐 작업만 `node test/smoke.js shots` 후 필요한 PNG 한두 장만 본다.
5. 배포: 빌드 결과(`docs/` 포함)를 커밋하고 main에 push → 1~2분 뒤 Pages에 반영. 독립 주소 확인은 `cd docs && python3 -m http.server 8766`.
   아티팩트도 갱신하려면 `Artifact`에 `file_path=dist/index.html`(모델 생략 시 유지). 아티팩트 `dev/` 사본은 더 이상 정본 아님.
6. 독립 주소 차이: `window.claude` 없음 → 프리셋은 localStorage(`hss.presets.v1`), 동기화는 Supabase(`supa.js`, 관리 시트에서 이메일+비밀번호 로그인), 저장 결과 시트에 `shareSave`(Web Share → ‘이미지 저장’으로 사진 앱). 서비스 워커 캐시 이름 `hjl-v1` — 모델 파일을 바꾸면 올릴 것. 보관함·프리셋은 주소(origin)별이라 예전 주소와 따로.

## 파일 지도 (src/ — 빌드 시 이 순서로 한 스크립트에 합쳐짐)
| 파일 | 내용 | 주요 진입점 |
|---|---|---|
| head.html / body.html / style.css | 뼈대·스타일. 가로형은 `@media (min-width:900px), (orientation:landscape) and (min-width:600px)` | `#app[data-tab]`, `.panel`, `.tabs` |
| gl.js | WebGL2 엔진. LightCraft(MIT) 수식 포팅. 패스: [warp]→[lens]→pre→평면(H,T,E,Mb,Mc,C,G)→main | `createRenderer().draw(opts)`, `buildLUT`, `lightOp`, `wbMatrix`, `MASK_KEYS` |
| xmp.js | 보정 키 기본값(`defAdj`, crs 이름 그대로), `GROUPS`, `parseXMP`/`toXMP`, zip, `BUILTIN` 프리셋 | |
| ai.js | onnxruntime-web 1.17.3(wasm, jsDelivr에서 지연 로드). `aiDepth`, `aiOutpaint`(MI-GAN 타일), `aiFaces`(YuNet), `aiSeg`(SegFormer-b0 ADE20K: 하늘·인물·나무·물 확률 128²) | `aiSession(name,label)`, `SEG_CLASSES` |
| app.js | 상태(`state`, `view`, `source`), 패널(`panelXxx`, `slider()`, `SL`), 자르기, 곡선, 내보내기, 프리셋 저장소(db) | `renderPanel`, `rebake`, `requestRender`, `commit`, `ACTIONS`, `SHEET_ACTIONS` |
| lut.js | LUT(.cube 3D/1D) 파싱·IndexedDB `hss-luts`·3D 텍스처 적용(곡선 뒤, 그레인 앞, 0~200%)·33³ 굽기·`.cube.txt` 내보내기 | `lutOpt`, `selectLut`, `bakeLut`, `cubeText` |
| focal.js | 해상도 한도(`capScale`: iOS 16MP·그 외 60MP), EXIF 35mm 환산 화각(`readExif`), 화각 자르기 | `setFocal`, `curFocal`, `decodeCapped` |
| sort.js | 내 프리셋 정렬(사용자 정의 `order` 필드·이름순 `localeCompare('ko')`·추가순), 관리 시트 손잡이 끌기. 정렬 방식은 localStorage `hss.psort` | `sortedOwn`, `saveOrder` |
| lib.js | 보관함(IndexedDB `hss-lib`), 자동 저장, 복귀 시 복구(`resume`, `resetGL`) | `saveSource`, `scheduleSave`, `openRec` |
| supa.js | 독립 주소용 Supabase 동기화. `window.claude.use`와 같은 모양의 흉내(collection/doc/set/update/delete/onSnapshot/where.get)라 initStore·LUT·정렬 코드 그대로. 표 `public.docs`(user_id, col 'main'·'lutstore/parts', id, data jsonb, RLS 본인 행만). main 쓰기는 기기 줄(`hjl.q`)로 오프라인에도 보존, 받기는 시작·복귀·20초마다. 토큰 `hjl.auth`. 표 만드는 SQL은 `supabase.sql`(2026-12 적용 완료, 이메일 확인 끔 `mailer_autoconfirm`). 관리 API(api.supabase.com, 프로젝트 bfvfoybelxsubgqtabmu)는 Claude 환경 `hjlightroom`에 저장된 토큰으로 호출 — 사용자가 토큰을 지웠을 수 있음(401이면 다시 요청). 예전 아티팩트 프리셋 23개는 2026-12에 사용자 계정으로 옮김(ArtifactData `data/users/me` → SQL insert) | `SUPA`, `supaBox`, `supaAuth` |
| sync.js | 동기화 상태(`store.sync`: pending/on/off, 관리 시트 `syncBox()`, 프리셋 탭 '동기화 꺼짐' 칩)·LUT 동기화(메타 `lut_<id>` kind:'lut' + `data/users/<id>/lutstore/parts` 16비트 base64 조각, 33³로 축소, 캐시 스냅샷에서는 삭제 안 함) | `setSync`, `syncLuts`, `uploadLut`, `fetchLut` |
| ruler.js | 모든 숫자 슬라이더 = Lucian #464 눈금자(관성·스프링·고무줄, 눈금 탭·두 번 탭=기본값). 숨은 `input[type=range]`로 `input`/`change` 이벤트를 보내 기존 처리기 재사용, 밖에서 값을 바꾸면 그 input에 `rsync` 이벤트 | `rulerHTML`, `initRulers`, `ruler` |
| ux.css / ux.js | Lucian UX/UI Prompt 이식(MIT, 원본 `lucian/`): 스위치 `sw()`(#433), 분할 탭 `seg()`(#416), 미리보기 비교 슬라이더(#060, 셰이더 `uSplit`), 처리 중 카드 `busy()`(#083), 토스트 `toast(msg, ms, {undo, kind})`(#435). 패널·시트를 다시 그린 뒤 `uxAfter(box)`로 탭 손잡이·스위치 애니메이션 복원 | `sw`, `seg`, `uxAfter`, `cmpToggle`, `toast`, `busy` |
| local.js | 마스크(선형·원형·브러시·얼굴·AI 영역 `seg`, 가이드 필터로 경계 다듬기), 얼굴 변형 `warpList`, 핀치 확대 제스처. 맨 끝에서 `boot()` 호출 | `maskLayers`, `panelMask`, `addMask` |

## 규칙·함정
- 보정값 키는 XMP `crs:` 이름과 같다(예: `Exposure2012`). 새 슬라이더 = `defAdj`+`GROUPS`(xmp.js) + `SL`(app.js) + 유니폼(gl.js `R.draw`).
- 기본값에서는 출력이 원본과 완전히 같아야 한다(smoke의 `identity` = 0).
- 좌표: 마스크·얼굴은 원본 0..1 좌표. `outToSrc`/`srcToOut`로 화면 프레임과 변환. 기하(회전·자르기)는 `bake()`가 2D 캔버스로 굽는다.
- 아티팩트 제약: 외부 fetch 불가(같이 올린 파일의 상대 경로만 가능), 스크립트는 cdnjs/jsDelivr만, 직접 다운로드 불가(downloads 능력 사용),
  올릴 수 있는 형식 제한(모델은 12MB 조각 `.wasm` 이름으로, 한 번 게시에 64MB까지). `alert/confirm` 없음.
- **`blob:` URL은 아티팩트 화면에서 이미지로 안 보인다** → `<img>`에는 항상 data URL(`dataURL(blob)`, `canvas.toDataURL`). 썸네일도 data URL 문자열로 저장.
- 마스크 보정 키 = `MASK_KEYS`(gl.js, 13개, 마지막이 `hue`). 늘리면 셰이더 `uMaskAdj[4*N]`·`L[N]`과 JS `mAdj` 크기를 함께 바꾼다.
- AI 영역 확률 지도는 `source.seg`에 두고 보관함 레코드 `seg`로 저장(히스토리 JSON에 넣지 않음).
- 전체 화면 미리보기: 상단 눈 아이콘 → `toggleView()`가 `#app[data-view]` + 가짜 탭 `'view'`(패널 없음)로 전환, 닫으면 이전 탭 복귀. 탭 전환은 항상 `setTab()` 사용. 검사 `node test/view.js`.
- 새 켜기/끄기 UI는 칩 대신 `sw(라벨, act, on)`, 2~5개 중 하나 고르기는 `seg(key, [[속성, 라벨, 선택]])`. Lucian 요소 CSS 값(크기·곡선·시간)은 바꾸지 말 것, 라이선스 주석 유지.
- 격자: `#grid`(body, gl 바로 위·마스크 오버레이 아래) = CSS 배경 선(삼분할+옅은 9분할, filter 없음 — 확대 시 큰 레이어 방지). `layoutStage()`가 gl과 같은 위치·크기로 맞춤, 자르기·확장 탭에선 숨김. 버튼은 `[data-grid-btn]`(상단 아이콘·전체 화면) → `setGrid()`, 상태 `hss.grid`.
- claude.ai 위쪽 줄(아티팩트 틀)은 페이지 코드로 못 숨김. 대신 `#btnFs` = Fullscreen API, `fullscreenEnabled`일 때만 보임(틀이 allow=fullscreen 안 주면/아이폰은 숨김). 완전히 없애려면 독립 주소 필요.
- 하단 탭(세로형) = 리퀴드 글래스 캡슐 `.dock`(body, nav#tabs를 감쌈, grid-area panel 위에 겹쳐 뜸) + 선택 렌즈 `.tab-lens`(`lensTo()`, renderPanel에서 호출). 패널은 `--dock-space`만큼 키우고 `.p-body` 아래 여백으로 막대 밑까지 스크롤. 홈 막대 아이폰은 `.home-ind`(ux.js)로 `--dock-b` 34px(iframe은 safe-area 0). 가로형은 `.dock{display:contents}`로 예전 격자 그대로. HIG 근거: Tab bars·Materials(iOS 26). Apple은 탭 5개 이하·넘침 탭 지양을 권하지만 편집 도구 9개라 가로 스크롤 유지(사용자 요청).
- iOS 홈 화면 앱(standalone)은 레이아웃 높이가 상태 막대만큼 짧게 잡혀 아래가 빔(사용자 확인, iOS 27) → `.ios-pwa`+`--app-h`=화면 높이(ux.js, **html에만** 적용 — body까지 주면 상태 막대만큼 아래가 잘림, 사용자 확인). 탭 막대는 가운데로 끌지 않고 가려진 탭만 범위 안에서 최소 스크롤(튐 방지). iOS 진동은 `haptic.want`로 모았다가 touchend/click에서 울림.
- 눈금자 매끄러움: 이동은 `translate3d` 직접 지정+`will-change`, 가장자리 흐림은 마스크 대신 배경색 그라데이션 덮개(`::before/::after`), 말풍선 튐은 WAAPI(강제 레이아웃 없음), 관성은 실제 경과 시간 기준 240Hz 적분.
- 프리셋 탭을 다시 그릴 때는 타일 줄 스크롤 유지(`renderPanel`의 `keep`), 탭을 새로 열 때만 선택 타일로 이동. `scrollIntoView`는 페이지째 움직일 수 있어 쓰지 않음. 검사 `node test/presettap.js`.
- 하단 탭 순서: 프리셋·자르기·라이트·컬러·블러·효과·디테일·부분·확장. 아이콘+글자, 폭 64px 고정, 휴대폰은 가로 스크롤 / 가로형은 5열 격자.
- 내려받기 허용 확장자에 `.cube` 없음 → `.cube.txt`로 저장(사용자가 파일 앱에서 .txt 삭제). Web Share API는 아티팩트에서 막힘.
- 원본 파일 Blob을 보관함에 그대로 저장(`source.blob`), 열 때 `decodeCapped`로 한도에 맞춰 축소. 내보내기는 GL 캔버스에서 바로 `toBlob`(사본 캔버스 없음, 메모리 절약).
- 저장 JPG에 원본 Exif를 옮김(`source.exif` = 원본에서 꺼낸 TIFF, 보관함 레코드 `exif`·확장 후에도 유지). 회전=1·크기·색공간 sRGB로 고치고 IFD1 썸네일 끊음. PNG는 안 넣음. 검사 `node test/exif.js`.
- 촉각: `haptic()`(ruler.js) — iOS 18+는 매번 head에 넣은 `<label><input type=checkbox switch></label>`를 눌렀다 지워 시스템 햅틱, 그 외는 `navigator.vibrate`(아티팩트 iframe에선 대개 막힘). **iOS는 pointerdown/up 등 사용자 동작 처리 중에만 울림 → 끄는 동안 눈금마다 울리기는 불가(사용자 확인: 진동 없음)**. 잡기·놓기·눈금 탭·두 번 탭에서 호출. 방식 a/b/c/off는 관리 시트 '진동 테스트'(`openHapticTest`)에서 사용자가 고름(`hss.haptic`). 사용자 보고(iOS 27·홈 화면 웹앱): 방식 a 진동 없음. 스위치(`sw()`)도 `switch` 속성으로 같은 효과.
- iOS: 백그라운드에서 캔버스·GL이 비워질 수 있음 → `resume()`이 Blob에서 다시 그림. 사진 앱 저장은 결과 이미지를 길게 눌러서만 가능.
- 색 엔진의 대비·검정 계열은 LightCraft의 RAW용 적합 곡선을 JPG에도 쓴다(의도적 선택). 노출 +의 하이라이트 롤오프는 자체 구현.
- 모델 출처(Hugging Face): depth-anything-v2-small(quantized), lxfater/inpaint-web migan.onnx, opencv/face_detection_yunet 2023mar, Xenova/segformer-b0-finetuned-ade-512-512(quantized).

## 아직 없는 것 (사용자에게 안내한 한계)
**결정(2026-11): iOS는 16MP 한도로 편집·저장 유지. 48MP 조각 처리 저장은 보류(필요 시 네이티브 앱 고려).** 임의 피사체 선택(SAM 류), RAW/DNG, XMP 안의 마스크/프로파일 불러오기, 턱선만 줄이는 변형, 보관함(사진) 기기 간 동기화(프리셋·LUT는 동기화됨), 독립 PWA(별도 호스팅 필요).

## dev 사본 게시용 files 맵
`{"dev/CLAUDE.md":"CLAUDE.md","dev/build.sh.txt":"build.sh","dev/src/head.html.txt":"src/head.html","dev/src/body.html.txt":"src/body.html","dev/src/style.css":"src/style.css","dev/src/gl.js":"src/gl.js","dev/src/xmp.js":"src/xmp.js","dev/src/ai.js":"src/ai.js","dev/src/app.js":"src/app.js","dev/src/lib.js":"src/lib.js","dev/src/local.js":"src/local.js","dev/test/smoke.js":"test/smoke.js","dev/test/ai.js":"test/ai.js","dev/test/look.js":"test/look.js","dev/test/lutfocal.js":"test/lutfocal.js","dev/src/lut.js":"src/lut.js","dev/src/focal.js":"src/focal.js","dev/src/sort.js":"src/sort.js","dev/src/sync.js":"src/sync.js","dev/test/sync.js":"test/sync.js","dev/test/presettap.js":"test/presettap.js","dev/src/ux.css":"src/ux.css","dev/src/ux.js":"src/ux.js","dev/src/ruler.js":"src/ruler.js","dev/test/ruler.js":"test/ruler.js","dev/test/focus.js":"test/focus.js","dev/test/exif.js":"test/exif.js","dev/test/sort.js":"test/sort.js","dev/test/view.js":"test/view.js","dev/test/sample.xmp.xml":"test/sample.xmp"}`
