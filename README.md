# 🌲 숲속 마을 미니 RPG

[three.js](https://threejs.org/)로 만든 1인칭 3D 미니 RPG입니다.
작은 숲속 마을을 돌아다니며 마을 사람들과 대화하고, 그들의 부탁(퀘스트)을 들어주세요.

## 실행 방법

설치할 것은 없습니다. 인터넷에 연결된 상태에서 HTML 파일을 브라우저로 열면 됩니다.
(three.js는 CDN(unpkg)에서 불러옵니다.)

- `index.html`: 게임 본편 (퀘스트 완료까지 플레이 가능)
- `world.html`: 4단계(상호작용) 개발 버전

더블클릭으로 열어도 되고, VS Code Live Server 같은 로컬 서버로 열어도 됩니다.

## 조작법

| 키 | 동작 |
|---|---|
| `W` `A` `S` `D` | 이동 |
| `Shift` | 달리기 |
| 마우스 | 둘러보기 |
| `E` | 대화 / 줍기 |
| `Esc` | 일시정지 (마우스 풀기) |

## 파일 구성

```
index.html   게임 화면 구조 (HTML)
style.css    화면 꾸미기 (UI, 대화창, 퀘스트 목록 등)
script.js    게임 로직 (3D 장면, 이동, 충돌, NPC, 퀘스트)
world.html   4단계 상호작용 버전 (한 파일짜리)
PLAN.md      단계별 기획 메모
```

> `script.js`는 일반 `<script defer>`로 불러오고, 그 안에서 `import()`로 three.js를 가져옵니다.
> `<script type="module" src="...">`로 바꾸면 더블클릭(file://)으로 열 때 브라우저가 막아서
> 로딩 화면에서 멈추니 주의하세요.
