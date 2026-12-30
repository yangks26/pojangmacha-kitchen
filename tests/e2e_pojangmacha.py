#!/usr/bin/env python3
"""🍢 포장마차 주방 시뮬레이터 — Playwright E2E 검증

  로컬:  python3 tests/e2e_pojangmacha.py --base http://127.0.0.1:8791 --shots docs/_probe
  라이브: python3 tests/e2e_pojangmacha.py --live --shots docs/screenshots

검증 항목
  1) 로비·로딩: 콘솔 오류 0 · 404/리소스 실패 0 · 타이틀/버튼 표시
  2) 자유 연습: 떡볶이·어묵탕·튀김 3종을 실제 포인터(마우스) 조작으로
     재료 넣기 → 붓기 → 휘젓기(드래그) → 접시로 퍼 담기 → 손님에게 서빙(드래그)까지 완주
  3) 양손 3D 모션: 조리 단계별 handPose(오른손 포즈·도구, 왼손 보조) 변화·handLog 기록 확인
  4) 절차적 사운드: sfxLog 에 주요 효과음 기록 확인 + 음소거 토글
  5) 영업(1일차): 주문 도착 → 1건 서빙 → 시간 경과로 나머지 놓침 → 정산 카드 → 최고기록 localStorage → 다음 날(7건) → 로비
  6) 반응형: 390×844 세로 · 844×390 가로 · 1280×800 데스크톱에서
     스크롤 0 · 가로 넘침 0 · HUD/말풍선/독 겹침 0 · 모든 조리 앵커가 HUD 밖(조작 가능 영역) 안에 있음
"""
import argparse, functools, http.server, json, math, os, socketserver, sys, threading, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WS = os.path.abspath(os.path.join(ROOT, "..", ".."))
if os.path.isdir(os.path.join(WS, ".pw", "browsers")):
    os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", os.path.join(WS, ".pw", "browsers"))
_sysroot = os.path.join(WS, ".pw", "sysroot", "usr", "lib", "x86_64-linux-gnu")
if os.path.isdir(_sysroot):
    os.environ.setdefault("LD_LIBRARY_PATH", _sysroot)

from playwright.sync_api import sync_playwright

VIEWS = [("390x844", 390, 844), ("844x390", 844, 390), ("1280x800", 1280, 800)]
PREP_KEYS = ["tteok.pan", "tteok.plate", "tteok.sauce", "tteok.tray.rice", "tteok.tray.fish", "tteok.tray.onion",
             "fish.pot", "fish.tray", "fish.cup",
             "fry.fryer", "fry.plate", "fry.tray.gimmari", "fry.tray.ojingeo", "fry.tray.mandu", "fry.batter"]

RESULTS = []


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), detail))
    print(("  PASS " if cond else "  FAIL ") + name + ((" — " + str(detail)) if detail else ""), flush=True)
    return bool(cond)


class PageWrap:
    def __init__(self, page, base, shots, tag=""):
        self.P = page; self.base = base; self.shots = shots; self.tag = tag
        self.console_err = []; self.page_err = []; self.bad = []
        page.on("console", self._console)
        page.on("pageerror", lambda e: self.page_err.append(str(e)))
        page.on("response", self._resp)

    def _console(self, m):
        if m.type == "error":
            self.console_err.append(m.text)

    def _resp(self, r):
        if r.status >= 400:
            self.bad.append((r.status, r.url))

    def goto(self, clear_storage=True):
        self.P.goto(self.base, wait_until="load")
        if clear_storage:
            self.P.evaluate("() => { try { localStorage.clear(); } catch (e) {} }")
            self.P.reload(wait_until="load")
        self.P.wait_for_function("() => window.__pk && window.__pk.debug.ready()", timeout=20000)
        self.P.wait_for_timeout(350)

    def ev(self, js, arg=None):
        return self.P.evaluate(js, arg) if arg is not None else self.P.evaluate(js)

    def A(self, key):
        # 시점이 화구 쪽으로 움직이는 동안에는 좌표가 바뀌므로 멈춘 뒤에 읽는다
        self.P.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))")
        self.P.wait_for_function("() => !__pk.world.camMoving", timeout=15000)
        p = self.ev("(k) => __pk.debug.anchor(k)", key)
        return p["x"], p["y"]

    def put(self, key):
        # 재료통에서 잡아 냄비로 끌어다 넣는다 (다른 메뉴 통은 아래 카드로 먼저 꺼낸다)
        st = key.split(".")[0]
        if self.P.evaluate("() => __pk.G.focus") != st:
            self.P.click('#dock [data-st="%s"]' % st)
        x, y = self.A(key)
        self.P.mouse.move(x, y)
        self.P.mouse.down()
        tx, ty = self.A({"tteok": "tteok.pan", "fish": "fish.pot", "fry": "fry.batter"}[st])
        self.P.mouse.move(tx, ty, steps=4)
        self.P.wait_for_timeout(120)
        self.P.mouse.up()

    def click_key(self, key):
        x, y = self.A(key)
        self.P.mouse.move(x, y)
        self.P.mouse.click(x, y)

    def drag(self, x1, y1, x2, y2, steps=12):
        self.P.mouse.move(x1, y1)
        self.P.mouse.down()
        self.P.mouse.move(x2, y2, steps=steps)
        self.P.mouse.up()

    def ctx_lost(self):
        try:
            return bool(self.ev("() => __pk.world.isContextLost()"))
        except Exception:
            return False

    @staticmethod
    def _blank(path):
        try:
            from PIL import Image
            im = Image.open(path).convert("RGB").resize((24, 16))
            data = list(im.getdata())
            return (sum(sum(p) for p in data) / (len(data) * 3)) > 235
        except Exception:
            return False

    def shot(self, name):
        path = os.path.join(self.shots, name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        # 헤드리스 소프트웨어 GL 환경에서는 프레임이 무거우면 WebGL 컨텍스트가 잠깐 끊겼다 복구된다.
        # 복구될 때까지 기다렸다가 캡처하고, 빈(흰) 프레임이면 다시 찍는다.
        for _ in range(8):
            t0 = time.time()
            while self.ctx_lost() and time.time() - t0 < 6:
                self.P.wait_for_timeout(300)
            if self.ctx_lost():
                continue
            try:
                self.P.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))")
            except Exception:
                pass
            self.P.wait_for_timeout(160)
            self.P.screenshot(path=path)
            if not self._blank(path):
                return path
            self.P.wait_for_timeout(450)
        return path

    def st(self, key):
        return self.ev("(k) => JSON.parse(JSON.stringify(__pk.G.stations[k]))", key)

    def hand(self):
        return self.ev("() => __pk.handPose")


# ---------------- 조리 흐름 (실제 포인터 조작) ----------------
def set_ts(W, v):
    W.ev("(v) => { __pk.G.timeScale = v; }", v)


def wait_step(W, key, step, boost=5.0, timeout=25000, no_anim=True):
    """게임 상태가 step 에 도달할 때까지 대기. 대기 중에는 테스트 시간 배율(boost)을 올려 빠르게."""
    set_ts(W, boost)
    expr = "() => __pk.G.stations.%s.step === '%s'%s" % (key, step, (" && !__pk.G.stations.%s.anim" % key) if no_anim else "")
    W.P.wait_for_function(expr, timeout=timeout)
    set_ts(W, 1.0)


def wait_cook_ready(W, key):
    """익힘 게이지가 완벽 구간(0.70~0.90)에 들어오면 멈춘다"""
    set_ts(W, 4.0)
    W.P.wait_for_function("() => __pk.G.stations.%s.doneness >= 0.55" % key, timeout=40000)
    set_ts(W, 1.2)
    W.P.wait_for_function("() => __pk.G.stations.%s.doneness >= 0.72" % key, timeout=20000, polling=25)
    set_ts(W, 0.3)  # 소프트웨어 렌더링(저fps) 환경에서 클릭 지연만큼 게이지가 넘어가지 않도록 감속


def flow_tteok(W, slot=0, shot_prefix=None):
    P = W.P
    W.put("tteok.tray.rice")
    P.wait_for_function("() => __pk.G.stations.tteok.added.rice === true", timeout=3000)
    W.put("tteok.tray.fish")
    W.put("tteok.tray.onion")
    P.wait_for_function("() => __pk.G.stations.tteok.step === 'sauce'", timeout=3000)
    W.put("tteok.sauce")
    wait_step(W, "tteok", "stir", boost=6.0)

    cx, cy = W.A("tteok.pan")
    R = min(62.0, max(26.0, cy * 0.18))
    P.mouse.move(cx + R, cy)
    P.mouse.down()
    P.wait_for_function("() => __pk.handPose.right.pose === 'stir' && __pk.handPose.right.tool === 'tteokLadle'", timeout=4000)
    hand_mid = W.hand()
    n_moves = 22
    for i in range(1, n_moves + 1):
        ang = i / float(n_moves) * 2 * math.pi * 1.35
        P.mouse.move(cx + math.cos(ang) * R, cy + math.sin(ang) * R)
        if i == 11 and shot_prefix:
            W.shot(shot_prefix + "_tteok_stir.png")
    P.mouse.up()
    P.wait_for_function("() => __pk.G.stations.tteok.step === 'plate'", timeout=4000)

    px, py = W.A("tteok.plate")
    W.drag(cx, cy, px, py, steps=3)
    wait_step(W, "tteok", "plated", boost=6.0)
    st = W.st("tteok")
    if shot_prefix:
        W.shot(shot_prefix + "_tteok_plated.png")
    px, py = W.A("tteok.plate")
    W.drag(px, py, *W.A("cust.%d" % slot), steps=3)
    P.wait_for_function("() => __pk.G.stations.tteok.step === 'ingredients'", timeout=4000)
    return {"hand_mid": hand_mid, "quality": st["quality"]}


def flow_fish(W, slot=1, shot_prefix=None):
    P = W.P
    W.put("fish.tray")
    wait_step(W, "fish", "cooking", boost=4.0, no_anim=False)
    wait_cook_ready(W, "fish")
    if shot_prefix:
        W.shot(shot_prefix + "_fish_cooking.png")
    hand_cook = W.hand()
    W.click_key("fish.pot")
    wait_step(W, "fish", "lifted", boost=6.0)
    hand_lift = W.hand()
    W.click_key("fish.cup")
    wait_step(W, "fish", "in_cup", boost=6.0)
    fx, fy = W.A("fish.pot"); cx, cy = W.A("fish.cup")
    W.drag(fx, fy, cx, cy, steps=3)
    wait_step(W, "fish", "plated", boost=6.0)
    st = W.st("fish")
    if shot_prefix:
        W.shot(shot_prefix + "_fish_plated.png")
    cx, cy = W.A("fish.cup")
    W.drag(cx, cy, *W.A("cust.%d" % slot), steps=3)
    P.wait_for_function("() => __pk.G.stations.fish.step === 'empty'", timeout=4000)
    return {"hand_cook": hand_cook, "hand_lift": hand_lift, "quality": st["quality"]}


def flow_fry(W, slot=2, variant="gimmari", shot_prefix=None):
    P = W.P
    W.put("fry.tray." + variant)
    wait_step(W, "fry", "coated", boost=5.0)
    W.click_key("fry.fryer")
    wait_step(W, "fry", "frying", boost=5.0)
    wait_cook_ready(W, "fry")
    if shot_prefix:
        W.shot(shot_prefix + "_fry_cooking.png")
    fx, fy = W.A("fry.fryer")
    # 위로 드래그해서 건지기
    P.mouse.move(fx, fy); P.mouse.down(); P.mouse.move(fx, fy - 46, steps=2); P.mouse.up()
    wait_step(W, "fry", "shaking", boost=6.0)
    hand_shake = W.hand()
    # 좌우로 흔들어 기름 털기 (3회)
    P.mouse.move(fx - 34, fy); P.mouse.down()
    for k in range(3):
        P.mouse.move(fx + 34, fy); P.mouse.move(fx - 34, fy)
    P.mouse.up()
    P.wait_for_function("() => __pk.G.stations.fry.step === 'drained'", timeout=4000)
    if shot_prefix:
        W.shot(shot_prefix + "_fry_drained.png")
    W.click_key("fry.plate")
    wait_step(W, "fry", "plated", boost=6.0)
    st = W.st("fry")
    px, py = W.A("fry.plate")
    W.drag(px, py, *W.A("cust.%d" % slot), steps=3)
    P.wait_for_function("() => __pk.G.stations.fry.step === 'empty'", timeout=4000)
    return {"hand_shake": hand_shake, "quality": st["quality"]}


def flow_for_order(W, o):
    """영업 주문 1건을 해당 메뉴 흐름으로 조리·서빙"""
    menu, slot, variant = o["menu"], o["slot"], o.get("variant")
    if menu == "tteok":
        return flow_tteok(W, slot)
    if menu == "fish":
        return flow_fish(W, slot)
    return flow_fry(W, slot, variant or "gimmari")


# ---------------- 테스트들 ----------------
def test_lobby_and_practice(browser, base, shots, tag):
    print("\n[1] 로비 + 자유 연습 3종 조리/서빙 (1280×800)", flush=True)
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="ko-KR")
    P = ctx.new_page()
    W = PageWrap(P, base, shots, tag)
    W.goto()
    check("로비 표시 + 게임 준비 완료", P.is_visible("#lobby") and P.is_visible("#btnStart") and P.is_visible("#btnPractice"))
    W.shot(tag + "01_lobby_desktop.png")

    P.click("#btnPractice")
    P.wait_for_function("() => __pk.G.mode === 'practice' && !document.getElementById('hud').hidden", timeout=5000)
    P.wait_for_timeout(500)
    idle = W.hand()
    check("자유 연습 진입: 연습 주문 3장(떡볶이·어묵탕·튀김)", W.ev("() => __pk.G.orders.filter(o => o.state === 'active').map(o => o.menu).join(',')") == "tteok,fish,fry")
    W.shot(tag + "02_kitchen_desktop.png")

    # 1) 떡볶이
    r1 = flow_tteok(W, 0, shot_prefix=tag + "p_")
    check("떡볶이: 재료→소스→휘젓기→접시→서빙 완료, 품질 %.2f" % r1["quality"], r1["quality"] >= 0.88)
    hm = r1["hand_mid"] or {}
    check("떡볶이 휘젓기 중 오른손 pose='stir' + tool='tteokLadle'", hm.get("right", {}).get("pose") == "stir" and hm.get("right", {}).get("tool") == "tteokLadle", hm.get("right"))
    check("떡볶이 휘젓기 중 왼손이 받침 포즈로 이동", hm.get("left", {}).get("x") != idle["left"]["x"] or hm.get("left", {}).get("y") != idle["left"]["y"], hm.get("left"))

    # 2) 어묵
    r2 = flow_fish(W, 1, shot_prefix=tag + "p_")
    check("어묵탕: 꼬치→익힘(초록구간)→건지기→컵→육수→서빙 완료, 품질 %.2f" % r2["quality"], r2["quality"] >= 0.88)
    check("어묵 건지기 직후 오른손 pose='holdSkewer'", (r2["hand_lift"] or {}).get("right", {}).get("pose") == "holdSkewer", (r2["hand_lift"] or {}).get("right"))
    check("어묵 익히는 중 왼손이 솥 옆 보조 포즈", (r2["hand_cook"] or {}).get("left", {}).get("pose") == "hold", (r2["hand_cook"] or {}).get("left"))

    # 3) 튀김
    r3 = flow_fry(W, 2, "gimmari", shot_prefix=tag + "p_")
    check("튀김: 반죽→기름→초록구간→건지기→흔들기→접시→서빙 완료, 품질 %.2f" % r3["quality"], r3["quality"] >= 0.88)
    check("튀김 기름 털기 중 오른손 pose='basket'", (r3["hand_shake"] or {}).get("right", {}).get("pose") == "basket", (r3["hand_shake"] or {}).get("right"))

    stats = W.ev("() => JSON.parse(JSON.stringify(__pk.G.stats))")
    check("연습 3접시 서빙·완벽 3접시 기록", stats["served"] == 3 and stats["perfect"] == 3, stats)

    # 손 로그: 여러 포즈/도구가 실제로 바뀌었는지
    hlog = W.ev("() => __pk.handLog")
    poses = sorted(set(x["right"] for x in hlog))
    tools = sorted(set(str(x["tool"]) for x in hlog if x["tool"]))
    lposes = sorted(set(x["left"] for x in hlog))
    check("handLog: 오른손 포즈 6종 이상 전환", len(poses) >= 6, poses)
    check("handLog: 국자 도구 2종 사용(tteokLadle·brothLadle)", "tteokLadle" in tools and "brothLadle" in tools, tools)
    check("handLog: 왼손 보조 포즈 전환", len(lposes) >= 2, lposes)
    check("양손 좌표가 실제로 움직임(handPose)", idle["right"]["x"] != W.hand()["right"]["x"], (idle["right"], W.hand()["right"]))

    sfx = [s["name"] for s in W.ev("() => __pk.sfxLog")]
    need = ["pick", "pour", "scoop", "lift", "shake", "perfect"]
    missing = [n for n in need if n not in sfx]
    check("절차적 효과음 기록(fail 없음): %s" % ",".join(need), not missing, "missing=%s" % missing)
    cerr = [e for e in W.console_err if "GPU stall" not in e]
    check("콘솔 오류 0", not cerr, cerr[:5])
    check("페이지 예외 0", not W.page_err, W.page_err[:5])
    check("404/리소스 실패 0", not W.bad, W.bad[:5])
    W.rounds = stats
    ctx.close()


def test_mute(browser, base):
    print("\n[2] 음소거 토글", flush=True)
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="ko-KR")
    P = ctx.new_page(); W = PageWrap(P, base, "/tmp")
    W.goto(); P.click("#btnPractice"); P.wait_for_timeout(300)
    P.click("#btnMute"); P.wait_for_timeout(120)
    m1 = P.get_attribute("#btnMute", "data-muted")
    P.click("#btnMute"); P.wait_for_timeout(120)
    m2 = P.get_attribute("#btnMute", "data-muted")
    check("음소거 버튼 토글(1→0)", m1 == "1" and m2 == "0", (m1, m2))
    ctx.close()


def test_layouts(browser, base, shots, tag):
    print("\n[3] 반응형 레이아웃 (390×844 · 844×390 · 1280×800)", flush=True)
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="ko-KR")
    P = ctx.new_page(); W = PageWrap(P, base, shots, tag)
    W.goto()
    for name, w, h in VIEWS:
        P.set_viewport_size({"width": w, "height": h})
        P.wait_for_timeout(360)
        # 로비
        lob = W.ev("""() => { const p = document.querySelector('#lobby .panel').getBoundingClientRect();
            const b1 = document.getElementById('btnStart').getBoundingClientRect(), b2 = document.getElementById('btnPractice').getBoundingClientRect();
            return { sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight,
              panel: [p.x, p.y, p.width, p.height], start: [b1.x, b1.y, b1.width, b1.height], prac: [b2.x, b2.y, b2.width, b2.height],
              over: document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight }; }""")
        ok_lob = (not lob["over"]) and lob["panel"][0] >= 0 and lob["panel"][1] >= 0 and lob["panel"][0] + lob["panel"][2] <= w + 0.5 and lob["panel"][1] + lob["panel"][3] <= h + 0.5 \
            and lob["start"][1] >= 0 and lob["start"][1] + lob["start"][3] <= h and lob["prac"][1] >= 0 and lob["prac"][1] + lob["prac"][3] <= h
        check("로비 %s: 넘침·잘림 없음, 패널/버튼 화면 안" % name, ok_lob, lob)
        W.shot(tag + "L_%s.png" % name)

    P.set_viewport_size({"width": 1280, "height": 800}); P.wait_for_timeout(200)
    P.click("#btnPractice"); P.wait_for_timeout(400)
    for name, w, h in VIEWS:
        P.set_viewport_size({"width": w, "height": h})
        P.wait_for_timeout(420)
        # 팝업/애니메이션 잔상 제거용 한 번 더 대기
        lay = W.ev("() => __pk.debug.layout()")
        info = W.ev("""() => {
          const rect = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
          const vis = (e) => e && e.offsetParent !== null && getComputedStyle(e).display !== 'none';
          const one = (id) => { const e = document.getElementById(id); return vis(e) ? rect(e) : null; };
          const bubbles = [...document.querySelectorAll('.bubble')].filter(vis).map(e => ({ ...rect(e), name: e.querySelector('.b-name').textContent }));
          const cards = [...document.querySelectorAll('#dock .card')].map(e => ({ ...rect(e), st: e.dataset.st }));
          return { W: innerWidth, H: innerHeight, sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight,
            topLeft: one('topLeft'), topRight: one('topRight'), hint: one('hintBar'), dock: one('dock'), cards, bubbles,
            anchors: __pk.debug.anchors(), layout: __pk.debug.layout() };
        }""")
        check("%s: 페이지 스크롤/가로 넘침 0" % name, info["sw"] <= w and info["sh"] <= h, (info["sw"], info["sh"], w, h))
        exp = "portrait" if w < h else "landscape"
        check("%s: %s 레이아웃 카메라" % (name, exp), lay == exp, lay)
        boxes = []
        for k in ("topLeft", "topRight", "hint", "dock"):
            if info[k]: boxes.append((k, info[k]))
        for i, b in enumerate(info["bubbles"]): boxes.append(("bubble%d" % i, b))
        for i, c in enumerate(info["cards"]): boxes.append(("card_%s" % c["st"], c))
        def inter(a, b):
            return not (a["x"] + a["w"] <= b["x"] + 0.5 or b["x"] + b["w"] <= a["x"] + 0.5 or a["y"] + a["h"] <= b["y"] + 0.5 or b["y"] + b["h"] <= a["y"] + 0.5)
        ov = []
        for i in range(len(boxes)):
            for j in range(i + 1, len(boxes)):
                a, bname = boxes[i][0], boxes[j][0]
                if (a == "dock" and bname.startswith("card_")) or (bname == "dock" and a.startswith("card_")): continue
                if inter(boxes[i][1], boxes[j][1]): ov.append((a, bname))
        check("%s: HUD·말풍선·독 겹침 0" % name, not ov, ov)
        outside = [k for k, b in boxes if b["x"] < -0.5 or b["y"] < -0.5 or b["x"] + b["w"] > info["W"] + 0.5 or b["y"] + b["h"] > info["H"] + 0.5]
        check("%s: 모든 HUD 요소 화면 안" % name, not outside, outside)
        # 말풍선 텍스트 잘림
        clip = W.ev("""() => [...document.querySelectorAll('.bubble')].filter(e => e.offsetParent !== null).filter(e => { const t = e.querySelector('.b-name'); return t.scrollWidth > t.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth; }).map(e => e.querySelector('.b-name').textContent)""")
        check("%s: 말풍선 글자 잘림 없음" % name, not clip, clip)
        # 조리 앵커가 HUD 아래·독 위의 조작 가능 영역 안에 있는지
        top_lim = max(info["topLeft"]["y"] + info["topLeft"]["h"], info["topRight"]["y"] + info["topRight"]["h"]) + 4
        bot_lim = info["hint"]["y"] - 4
        bad = []
        for a in info["anchors"]:
            if a["key"].startswith("cust."): continue
            if not (6 <= a["x"] <= w - 6 and top_lim <= a["y"] <= bot_lim): bad.append(a)
            for k, b in boxes:
                if k.startswith("card_") or k == "dock": continue
                if b["x"] <= a["x"] <= b["x"] + b["w"] and b["y"] <= a["y"] <= b["y"] + b["h"]: bad.append({**a, "under": k})
        check("%s: 조리 앵커 15개 모두 조작 가능 영역(HUD 아래·독 위) 안" % name, not bad, bad)
        W.shot(tag + "G_%s.png" % name)
    ctx.close()


def test_day_flow(browser, base, shots, tag):
    print("\n[4] 영업 1일차: 주문→서빙→놓침→정산→최고기록→다음 날", flush=True)
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="ko-KR")
    P = ctx.new_page(); W = PageWrap(P, base, shots, tag)
    W.goto()
    P.click("#btnStart")
    P.wait_for_function("() => __pk.G.mode === 'day'", timeout=4000)
    check("영업 시작: 1일차 6건 주문 편성", W.ev("() => __pk.G.stats.ordered") == 6 and W.ev("() => __pk.G.day") == 1)
    set_ts(W, 3.0)
    P.wait_for_function("() => __pk.G.orders.filter(o => o.state === 'active').length >= 2", timeout=15000)
    set_ts(W, 1.0)
    check("손님 2명 주문 도착(말풍선 2개)", P.evaluate("() => [...document.querySelectorAll('.bubble')].filter(e => e.style.display !== 'none').length") >= 2)
    o = W.ev("() => JSON.parse(JSON.stringify(__pk.G.orders.find(o => o.state === 'active')))")
    res = flow_for_order(W, o)
    P.wait_for_function("() => __pk.G.stats.served === 1", timeout=5000)
    s = W.ev("() => JSON.parse(JSON.stringify(__pk.G.stats))")
    check("주문 1건(%s) 조리·서빙 완료 → 매출 %d원" % (o["menu"], s["sales"]), s["served"] == 1 and s["sales"] > 0, s)
    W.shot(tag + "D_served_desktop.png")

    # 시간을 빠르게 흘려 나머지 주문이 놓쳐지고 정산까지 가게
    W.ev("() => { __pk.G.timeScale = 30; }")
    P.wait_for_function("() => __pk.G.mode === 'settle'", timeout=40000)
    P.wait_for_timeout(250)
    W.ev("() => { __pk.G.timeScale = 1; }")
    ok = P.is_visible("#settle") and P.is_visible("#btnRetry") and P.is_visible("#btnNextDay") and P.is_visible("#btnSettleLobby")
    check("정산 카드 표시(다시 하기·다음 날·로비 버튼)", ok)
    res = W.ev("() => JSON.parse(JSON.stringify(__pk.G.lastResult))")
    check("정산: served 1 · missed 5 · 매출=기본+팁", res["served"] == 1 and res["missed"] == 5 and res["sales"] == res["base"] + res["tips"], {k: res[k] for k in ("served", "missed", "base", "tips", "sales", "perfectRate", "newBestSales")})
    rec = W.ev("() => JSON.parse(localStorage.getItem('pk_records_v1'))")
    check("localStorage 최고기록 저장(plays=1, bestSales=오늘 매출)", rec and rec.get("plays") == 1 and rec.get("bestSales") == res["sales"], rec)
    W.shot(tag + "D_settle_desktop.png")

    P.click("#btnNextDay")
    P.wait_for_function("() => __pk.G.mode === 'day' && __pk.G.day === 2", timeout=5000)
    check("다음 날 → 2일차 7건 주문", W.ev("() => __pk.G.stats.ordered") == 7)
    W.ev("() => { const b = document.getElementById('btnHome'); b.click(); b.click(); }")
    P.wait_for_timeout(200)
    check("로비 복귀 + 최고 기록 표시", P.is_visible("#lobby") and "최고 매출" in P.inner_text("#lobbyBest"), P.inner_text("#lobbyBest"))
    cerr = [e for e in W.console_err if "GPU stall" not in e]
    check("영업 테스트 콘솔 오류 0 · 예외 0", not cerr and not W.page_err, (cerr[:3], W.page_err[:3]))
    ctx.close()


def test_live(browser, base, shots):
    print("\n[LIVE] 라이브 URL 검증: %s" % base, flush=True)
    ctx = browser.new_context(viewport={"width": 1280, "height": 800}, locale="ko-KR")
    P = ctx.new_page(); W = PageWrap(P, base, shots, "live_")
    W.goto(clear_storage=False)
    check("라이브 로비 로딩", P.is_visible("#lobby") and P.is_visible("#btnStart"))
    W.shot("01_live_lobby_desktop.png")
    P.click("#btnPractice")
    P.wait_for_function("() => __pk.G.mode === 'practice'", timeout=6000)
    P.wait_for_timeout(500)
    W.shot("02_live_kitchen_desktop.png")

    # 라이브 '조리·양손 액션' 스크린샷: 어묵 꼬치를 솥에 담그고 손이 솥 위에서 익힘 게이지를 가리키는 순간
    W.put("fish.tray")
    P.wait_for_function("() => __pk.G.stations.fish.step === 'cooking'", timeout=4000)
    P.wait_for_function("() => __pk.G.stations.fish.doneness >= 0.15", timeout=12000)
    P.mouse.move(*W.A("fish.pot"))
    P.wait_for_function("() => __pk.handPose.right.pose === 'hover'", timeout=4000)
    W.shot("03_live_cooking_hands.png")
    # 어묵탕 마무리 (건지기 → 컵 → 육수 → 서빙)
    P.wait_for_function("() => __pk.G.stations.fish.doneness >= 0.72", timeout=25000, polling=40)
    set_ts(W, 0.3)
    W.click_key("fish.pot")
    wait_step(W, "fish", "lifted", boost=6.0)
    W.click_key("fish.cup")
    wait_step(W, "fish", "in_cup", boost=6.0)
    W.drag(*W.A("fish.pot"), *W.A("fish.cup"), steps=3)
    wait_step(W, "fish", "plated", boost=6.0)
    W.drag(*W.A("fish.cup"), *W.A("cust.1"), steps=3)
    P.wait_for_function("() => __pk.G.stations.fish.step === 'empty'", timeout=4000)
    r1 = flow_tteok(W, 0)
    check("라이브 떡볶이 완주, 품질 %.2f" % r1["quality"], r1["quality"] >= 0.88)
    r3 = flow_fry(W, 2, "gimmari")
    check("라이브 튀김 완주, 품질 %.2f" % r3["quality"], r3["quality"] >= 0.88)
    s = W.ev("() => JSON.parse(JSON.stringify(__pk.G.stats))")
    check("라이브 연습 3접시 서빙·완벽 3", s["served"] == 3 and s["perfect"] == 3, s)

    # 모바일 세로 라이브 스크린샷 (손은 휴식 자세로)
    P.set_viewport_size({"width": 390, "height": 844}); P.wait_for_timeout(400)
    P.evaluate("() => { __pk.ctl.inside = false; }")
    P.wait_for_timeout(1500)
    W.shot("04_live_mobile_portrait.png")
    lay = W.ev("() => __pk.debug.layout()")
    check("라이브 모바일 세로 레이아웃(portrait)", lay == "portrait", lay)
    ov = W.ev("() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight")
    check("라이브 모바일 세로 넘침 없음", not ov)
    P.set_viewport_size({"width": 1280, "height": 800}); P.wait_for_timeout(400)
    errs = [e for e in W.page_err]
    cerr = [e for e in W.console_err if "GPU stall" not in e]
    bad = [b for b in W.bad if "favicon" not in b[1]]
    check("라이브 콘솔 오류 0", not cerr, cerr[:5])
    check("라이브 페이지 예외 0", not errs, errs[:5])
    check("라이브 404/리소스 실패 0", not bad, bad[:5])
    ctx.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default=None)
    ap.add_argument("--live", action="store_true")
    ap.add_argument("--shots", default=os.path.join(ROOT, "docs", "_probe"))
    ap.add_argument("--only", default="")
    args = ap.parse_args()
    shots = os.path.join(ROOT, args.shots) if not os.path.isabs(args.shots) else args.shots
    os.makedirs(shots, exist_ok=True)

    LIVE_URL = "https://yangks26.github.io/pojangmacha-kitchen/"
    if args.base is None:
        base = LIVE_URL if args.live else "http://127.0.0.1:8791"
    else:
        base = args.base
    httpd = None
    if not args.live:
        class H(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *a): pass
        port = int(base.rsplit(":", 1)[1].split("/")[0]) if ":" in base else 8791
        socketserver.ThreadingTCPServer.allow_reuse_address = True
        handler = functools.partial(H, directory=ROOT)
        try:
            httpd = socketserver.ThreadingTCPServer(("127.0.0.1", port), handler)
            threading.Thread(target=httpd.serve_forever, daemon=True).start()
        except OSError:
            httpd = None  # 이미 서버가 떠 있음
        base = base.rstrip("/") + "/"

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--enable-webgl", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"])
        try:
            if args.live:
                test_live(browser, base, shots)
            else:
                tag = ""
                only = [s for s in args.only.split(",") if s]
                if not only or "practice" in only: test_lobby_and_practice(browser, base, shots, tag)
                if not only or "mute" in only: test_mute(browser, base)
                if not only or "layouts" in only: test_layouts(browser, base, shots, tag)
                if not only or "day" in only: test_day_flow(browser, base, shots, tag)
        finally:
            browser.close()
    if httpd:
        httpd.shutdown()

    passed = sum(1 for r in RESULTS if r[1]); failed = [r for r in RESULTS if not r[1]]
    print("\n==== 결과: %d 통과 / %d 실패 (총 %d) ====" % (passed, len(failed), len(RESULTS)))
    for name, _, detail in failed:
        print("  FAIL:", name, "—", detail)
    return 0 if not failed else 1


if __name__ == "__main__":
    sys.exit(main())
