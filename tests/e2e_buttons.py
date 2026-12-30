"""하단 버튼만으로 3종을 만들어 서빙하는 흐름 (폰 세로 화면). 사용: python3 tests/e2e_buttons.py"""
import subprocess, sys, time
from playwright.sync_api import sync_playwright
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8797'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
try:
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        P = b.new_page(viewport={'width': 390, 'height': 760}); errs = []
        P.on('pageerror', lambda e: errs.append(str(e)))
        P.goto('http://127.0.0.1:8797/'); P.wait_for_function("() => window.__pk && __pk.debug.ready()", timeout=60000)
        P.click('#btnPractice')
        def press(sel): P.click('#actions button%s:not([disabled])' % sel, timeout=60000)
        def act(i): press('[data-act="%s"]' % i)
        def step(k, s): P.wait_for_function("() => __pk.G.stations.%s.step === '%s'" % (k, s), timeout=90000)
        for i in ['rice', 'fish', 'onion']: act('tap:tteok:tray:' + i)
        act('tap:tteok:sauce'); step('tteok', 'stir')
        box = P.locator('#actions button').bounding_box()
        P.mouse.move(box['x'] + 50, box['y'] + 30); P.mouse.down(); step('tteok', 'plate'); P.mouse.up(); print('PASS 꾹 눌러 젓기')
        act('tap:tteok:plate'); step('tteok', 'plated'); act('serve'); step('tteok', 'ingredients'); print('PASS 떡볶이 서빙')
        P.click('#dock [data-st="fish"]'); act('tap:fish:tray')
        P.wait_for_function("() => __pk.G.stations.fish.doneness >= 0.7", timeout=90000); act('tap:fish:pot'); step('fish', 'lifted')
        act('tap:fish:cup'); step('fish', 'in_cup'); act('broth'); step('fish', 'plated'); act('serve'); step('fish', 'empty'); print('PASS 어묵탕 서빙')
        P.click('#dock [data-st="fry"]'); act('tap:fry:tray:mandu'); step('fry', 'coated'); act('tap:fry:fryer')
        P.wait_for_function("() => __pk.G.stations.fry.doneness >= 0.7", timeout=90000); act('tap:fry:fryer'); step('fry', 'shaking')
        for n in range(3): act('tap:fry:fryer'); P.wait_for_timeout(300)
        step('fry', 'drained'); act('tap:fry:plate'); step('fry', 'plated'); act('serve'); step('fry', 'empty'); print('PASS 튀김 서빙')
        P.click('#dock [data-st="fry"]'); act('tap:fry:tray:gimmari'); step('fry', 'coated')
        P.evaluate("() => { __pk.G.stations.fry.step = 'plated' }"); act('trash'); step('fry', 'empty'); print('PASS 버리기')
        P.click('#btnHome'); P.click('#btnStart'); P.wait_for_timeout(500); P.click('#btnHome')
        assert P.evaluate("() => __pk.G.mode") == 'day'; P.click('#btnHome'); assert P.evaluate("() => __pk.G.mode") == 'lobby'; print('PASS 영업 중 나가기 확인')
        assert not errs, errs
        b.close()
finally:
    srv.terminate()
