"""From client/: uv run --with playwright python tests/reconnection.py (installed Chrome)."""
import os
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

fixture = Path(__file__).with_name('reconnection-fixture.mjs')
with subprocess.Popen(['node', str(fixture)], stdout=subprocess.PIPE, text=True, encoding='utf-8') as server:
    try:
        assert server.stdout is not None
        for line in server.stdout:
            if line.startswith('MEDIQ_PORT='):
                port = int(line.split('=')[1])
                break
        else:
            raise RuntimeError('Local MediQ test fixture did not start')
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='chrome', headless=True)
            page = browser.new_page()
            base = f'http://127.0.0.1:{port}'
            page.goto(base)
            buttons = [page.get_by_role('button', name=name, exact=True) for name in (
                'Call Next Patient', 'Complete', 'Skip / Absent', 'Pause Queue',
                'Emergency Triage', 'Check-In', 'Skip', 'Recall',
            )]
            for button in buttons:
                expect(button).to_be_enabled()
            buttons[4].click()
            submit = page.get_by_role('button', name='Insert Urgent Patient')
            expect(submit).to_be_enabled()

            assert page.request.get(f'{base}/test/drop').ok
            expect(page.get_by_text('Connection lost. Reconnecting…')).to_be_visible(timeout=8000)
            for button in [*buttons, submit]:
                expect(button).to_be_disabled()

            # Socket reconnects before the server releases a fresh snapshot.
            page.wait_for_function("url => fetch(url).then(r => r.json()).then(s => s.joins >= 2)",
                                   arg=f'{base}/test/status', timeout=12000)
            expect(page.get_by_text('Reconnecting to the live queue…')).to_be_visible()
            for button in [*buttons, submit]:
                expect(button).to_be_disabled()

            assert page.request.get(f'{base}/test/resume').ok
            expect(page.get_by_text('Reconnecting to the live queue…')).to_have_count(0)
            for button in [*buttons, submit]:
                expect(button).to_be_enabled()
            page.get_by_role('button', name='Cancel').click()
            page.set_viewport_size({'width': 1440, 'height': 1040})
            expect(page.get_by_role('heading', name='Patient flow')).to_be_visible()
            expect(page.get_by_role('heading', name='Patient preview')).to_be_visible()
            screenshot_dir = os.getenv('MEDIQ_SCREENSHOT_DIR')
            if screenshot_dir:
                page.screenshot(path=str(Path(screenshot_dir) / 'mediq-desktop.png'), full_page=True)
            page.set_viewport_size({'width': 390, 'height': 844})
            page.get_by_role('button', name='Patient view').click()
            expect(page.get_by_role('heading', name='Your visit')).to_be_visible()
            page.get_by_label('Preview a token').select_option('2')
            expect(page.get_by_text('Demo booked', exact=True)).to_be_visible()
            expect(page.get_by_text('Check in to get your wait estimate.')).to_be_visible()
            expect(page.get_by_text('Estimated Wait Time', exact=True)).to_have_count(0)
            page.get_by_label('Preview a token').select_option('4')
            expect(page.get_by_text('~7 mins', exact=True)).to_be_visible()
            assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
            if screenshot_dir:
                page.screenshot(path=str(Path(screenshot_dir) / 'mediq-mobile.png'), full_page=True)
            browser.close()
            print('PASS: clinic controls lock during disconnect and resync, then recover')
    finally:
        server.terminate()
