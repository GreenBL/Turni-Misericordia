"""From the repository root run python scripts/check-browser.py with Playwright and Chromium."""
import json
import os
import re
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


# Real frontend, local synthetic state. Never send test keys or actions to Apps Script.
FIXTURE = """
const originalFetch=window.fetch;
window.saves=[];
window.fetch=async (url,options)=>{
  if(String(url).startsWith("https://script.google.com")){
    const payload=JSON.parse(options?.body||"{}");
    const role=window.testRole,st=demoComponi("VALENTI");
    if(payload.azione==="prenotazioni_salva"){
      saves.push({keys:payload.turni,hours:payload.orari,absent:payload.assenze});
      if(saves.length===1)return Response.json({ok:true,authProtocol:1});
    }
    const assenze=Object.fromEntries((saves.at(-1)?.absent||[]).map(d=>[d,{VALENTI:"Assenza"}]));
    const next={aperte:true,assenzeProtocol:1,disponibilita:{festivi:[5],assenze:{...assenze,4:{VALENTI:"Permesso"}}},settimana:spostaData(demoSettimana,7),slot:st.slot,
                miei:saves.at(-1)?.keys||st.miei,orari:{"0-M":{VALENTI:"08:00–12:00"}}};
    return Response.json({...st,bloccati:true,disponibilitaProtocol:1,servizi:[],authProtocol:1,authReady:true,
      rolesProtocol:1,authNome:["guest","supervisor"].includes(role)?role:"VALENTI",
      authRole:role,versione:"settimane-2",eventi:[],nonDisponibili:["0-M","6-M","6-P"],
      prenotazioni:next});
  }
  if(new URL(url,location.href).origin!==location.origin)throw Error("External request");
  return originalFetch(url,options);
};
"""


def check_themes(page):
    # Use the same synthetic member to verify all palettes and a locked theme.
    result = page.evaluate("""() => {
      const root=document.documentElement;
      const previous=localStorage.getItem(careerKey()),season=root.dataset.xmas;
      const style=el=>getComputedStyle(el);
      const token=name=>style(root).getPropertyValue(name).trim();
      const test=(ok,id)=>{if(!ok)throw Error("Theme regression: "+id);};
      const apply=(theme,level)=>{careerSave({...careerPrefs(),theme,lastLevel:level});careerThemeApply();};
      try {
        for(const t of CAREER_THEMES){
          apply(t.id,t.level-1);
          test(!root.dataset.careerTheme,t.id+" lock");
          apply(t.id,t.level);
          for(const seasonal of ["0","1"]){
            root.dataset.xmas=seasonal;
            test(root.dataset.careerTheme===t.id,t.id);
            test(token("--u4-bg")===t.bg&&token("--u4-list")===t.card,t.id+" surfaces");
            test(token("--u4-accent")===t.brand&&token("--week-highlight")===t.accent,t.id+" accents");
            test(document.querySelector('meta[name="theme-color"]').content===t.bg,t.id+" chrome");
            const selected=document.querySelector('#u4-week-days [aria-pressed=true]');
            test(style(selected).backgroundColor===style($("u4-today")).color,t.id+" week");
          }
        }
        apply("",1);
        test(token("--u4-bg")===(root.dataset.tema==="light"?"#fff0eb":"#291016"),"December");
        root.dataset.xmas="0";syncThemeChrome();
        test(token("--u4-bg")===(root.dataset.tema==="light"?"#f3f6fb":"#0b1422"),"classic");
        const card=document.createElement("div");
        careerAppearanceRender({level:3},card,"themes");
        test(card.querySelectorAll(".career-theme-card:enabled").length===2,"picker");
        return CAREER_THEMES.length;
      } finally {
        root.dataset.xmas=season;
        if(previous===null)localStorage.removeItem(careerKey());
        else localStorage.setItem(careerKey(),previous);
        careerThemeApply();
      }
    }""")
    print(result, "themes OK",flush=True)


def check(browser, base, role, width, theme):
    errors = []
    page = browser.new_page(viewport={"width":width,"height":800}, is_mobile=width<700,
                            has_touch=width<700, timezone_id="Europe/Rome",
                            reduced_motion="reduce")
    page.set_default_timeout(6000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(f"window.testRole={json.dumps(role)};" + FIXTURE)
    page.add_init_script(f"localStorage.setItem('turni-tema','{theme}')")
    if role != "login":
        page.add_init_script("localStorage.setItem('turni-auth-session','a'.repeat(64));"
                             "localStorage.setItem('turni-auth-protocol','1')")
    page.goto(base)
    el = page.locator
    expect(el("#startup-splash")).to_be_hidden()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    if role == "login":
        el("#auth-key").fill("ABC")
        expect(el("#auth-activate")).to_be_disabled()
        assert page.evaluate("updateBlocked()")
        el("#auth-key").fill("ABCDEFGHJKLMNPQRSTUVWXYZ")
        expect(el("#auth-activate")).to_be_enabled()
    elif role in ("guest","supervisor"):
        expect(el("#tabs")).to_be_hidden()
        expect(el("#u4-nav")).to_be_hidden()
        expect(el("#booking-home-cta")).to_be_hidden()
        expect(el("#u4-book-now")).to_be_hidden()
        expect(el("#supervisor-next" if role=="supervisor" else "#sez-settimana")).to_be_visible()
    else:
        expect(el("#u4-week-days button")).to_have_count(7)
        if width < 700:
            check_themes(page)
            expect(el("#settimana > .sg:visible")).to_have_count(1)
            assert page.evaluate('document.querySelector("#sez-settimana").offsetTop < document.querySelector("#booking-home").offsetTop')
            el("#u4-week-all").click()
        expect(el("#settimana > .sg:visible")).to_have_count(7)
        el("#u4-today").click()
        page.evaluate("apriGiornoMenu(6)")
        el("#giorno-menu-richiesta").click()
        expect(el("#rq-tipo button:visible")).to_have_count(4)
        weeks = el("#rq-giorno .rq-date-week")
        expect(weeks).to_have_count(2)
        weeks.last.locator('[data-g="2"]').click()
        el('#rq-tipo [data-t="Malattia"]').click()
        expect(el("#rq-note-field")).to_be_hidden()
        page.keyboard.press("Escape")
        page.wait_for_function("!document.documentElement.dataset.u4OverlayOpen")
        sticky=el("#u4-book-now")
        expect(sticky).to_be_visible()
        expect(sticky).to_have_text("Modifica prenotazione")
        assert page.evaluate("""() => {
            const card=$("booking-home");
            return [getComputedStyle(card),getComputedStyle(card,"::before")].every(s=>s.animationName==="none");
        }""")
        page.evaluate("S.prenotazioni.aperte=false;disegnaStato()")
        expect(sticky).to_be_hidden()
        page.evaluate("window.originalMine=S.prenotazioni.miei; S.prenotazioni.miei=[];S.prenotazioni.aperte=true;disegnaStato()")
        expect(sticky).to_have_text("Prenota turni")
        page.evaluate("S.prenotazioni.miei=window.originalMine;disegnaStato();scrollTo(0,document.body.scrollHeight)")
        expect(sticky).to_have_text("Modifica prenotazione")
        assert sticky.evaluate("""b=>{
            const r=b.getBoundingClientRect(), plus=$("u4-action-toggle").getBoundingClientRect();
            return r.width>=200 && r.left>=0 && r.bottom<=innerHeight &&
              (!plus.width || (r.right<plus.left && r.bottom===plus.bottom)) &&
              (innerWidth>=1000||r.bottom<$("u4-nav").getBoundingClientRect().top);
        }""")
        sticky.click()
        jump = el("#booking-jump button")
        expect(jump).to_have_count(7)
        jump.nth(2).click()
        assert page.evaluate("document.activeElement===$('booking-days').children[2] && !bookingDirty()")
        assert page.evaluate("updateBlocked(true)")
        el("#booking-clear").click()
        expect(jump.first).to_have_attribute("data-count","1")
        expect(jump.nth(1)).to_have_attribute("data-count","0")
        locked = el('[data-book-slot="0-M"]')
        expect(locked).to_be_disabled()
        expect(locked).to_have_attribute("aria-pressed","true")
        for day in [0,4,5]:
            expect(el(f'[data-book-absence="{day}"]')).to_have_count(0)
        absent = el('[data-book-absence="3"]')
        absent.click()
        expect(el('[data-book-slot="3-M"]')).to_be_disabled()
        expect(jump.nth(3)).to_have_attribute("data-absent","true")
        absent.click()
        expect(el('[data-book-slot="3-M"]')).to_be_enabled()
        absent.click()
        el('[data-book-slot="2-P"]').click()
        expect(el('[data-book-absence="2"]')).to_have_count(0)
        el('[data-book-clock="2-P"]').click()
        el('#booking-from').press("ArrowRight")
        el('[data-book-range="confirm"]').click()
        page.evaluate("S.prenotazioni.aperte=false;bookingRemoteUpdate(S.prenotazioni)")
        expect(el("#booking-save")).to_be_disabled()
        page.evaluate("S.prenotazioni.aperte=true;bookingRemoteUpdate(S.prenotazioni)")
        expect(el("#booking-save")).to_be_enabled()
        el("#booking-save").click()
        expect(el("#booking-feedback")).to_contain_text("non confermato")
        assert page.evaluate("saves.length") == 1
        assert page.evaluate("saves[0].absent") == [3]
        assert page.evaluate("saves[0].keys.sort()") == ["0-M","2-P"]
        assert page.evaluate("saves[0].hours['0-M']") == "08:00–12:00"
        el("#booking-save").click()
        expect(el("#booking-panel")).to_be_hidden()
        el("#booking-home-cta").click()
        expect(absent).to_have_attribute("aria-pressed","true")
        absent.click()
        expect(el("#booking-save")).to_be_enabled()
        el("#booking-save").click()
        expect(el("#booking-panel")).to_be_hidden()
        assert page.evaluate("saves.at(-1).absent") == []
        el('[data-u4-top="apri-impostazioni"]').click()
        expect(el("#settings-panel")).to_have_class(re.compile(r'.*aperta.*'))
        assert page.evaluate("updateBlocked() && !updateBlocked(true)")
        page.keyboard.press("Escape")
        page.wait_for_function('!document.documentElement.dataset.u4OverlayOpen')
        el('[data-u4-top="apri-push"]').click()
        expect(el("#push-close")).to_be_visible()
        el("#comms-radio").click()
        expect(el("#radio-mode")).to_have_text("OFF")
        expect(el("#radio-talk")).to_be_disabled()
        expect(el("#radio-up")).to_be_disabled()
        el("#radio-down").click()
        expect(el("#radio-volume")).to_have_text("09")
        el("#radio-up").click()
        expect(el("#radio-volume")).to_have_text("10")
        for name, output, low, high in [("volknob","volume","09","10"), ("sql","sql-value","2","3")]:
            pad=el("#radio-"+name+"-pad")
            value=el("#radio-"+output)
            tap=pad.tap if width<700 else pad.click
            tap(position={"x":9,"y":26})
            expect(value).to_have_text(low)
            tap(position={"x":67,"y":26})
            expect(value).to_have_text(high)
            box=pad.bounding_box()
            x,y=box["x"]+38,box["y"]+26
            page.mouse.move(x,y)
            page.mouse.down()
            page.mouse.move(x,y+11)
            expect(value).to_have_text(low)
            page.mouse.move(x,y)
            page.mouse.up()
            expect(value).to_have_text(high)
        assert el("#radio-dial").evaluate("d=>d.scrollWidth<=d.clientWidth")
        el("#radio-options > summary").click()
        expect(el("#radio-noise")).to_be_visible()
        el("#radio-noise").press("ArrowRight")
        expect(el("#radio-noise-value")).to_have_text("65%")
        assert page.evaluate('localStorage.getItem("turni-radio-noise")') == "65"
        el("#radio-preview").click()
        assert el("#radio-options").evaluate("d=>d.scrollWidth<=d.clientWidth")
        el("#radio-options > summary").click()
        el("#comms-push").click()
        el("#push-close").click()
        page.wait_for_function("!document.documentElement.dataset.u4OverlayOpen")
        for tab in ["avvisi","calendario","turni"]:
            el(f'[data-u4-tab="{tab}"]').click()
            expect(el("#pannello-"+tab)).to_be_visible()
            if tab == "turni":
                expect(el("#fab")).to_be_hidden()
                continue
            expect(sticky).to_be_hidden()
            fab = el("#fab")
            expect(fab).to_be_visible()
            assert fab.evaluate("""button => {
                const reference = getComputedStyle(document.getElementById("u4-action-toggle"));
                const style = getComputedStyle(button);
                return ["width","height","borderRadius","backgroundColor","color","boxShadow"]
                    .every(key => style[key] === reference[key]) && !button.innerText.trim();
            }""")
            expect(fab.locator("svg")).to_be_visible()
            fab.click()
            dialog = "#scrivi" if tab == "avvisi" else "#cal-modal"
            expect(el(dialog)).to_have_class(re.compile(r".*aperta.*"))
            page.keyboard.press("Escape")
            page.wait_for_function("!document.documentElement.dataset.u4OverlayOpen")
        el('[data-u4-tab="profilo"]').click()
        expect(el("#profile-back")).to_be_visible()
        if role=="member":
            page.wait_for_function("!!navigator.serviceWorker.controller")
            page.context.set_offline(True)
            page.reload()
            assert page.evaluate("APP_BUILD") == json.loads(Path("version.json").read_text())["build"]
            assert page.evaluate("typeof bookingOpen==='function' && document.documentElement.dataset.ui4==='1'")
    assert not errors, errors
    page.context.close()
    print(role,width,theme,"OK",flush=True)


with ThreadingHTTPServer(("127.0.0.1",0),Handler) as server, sync_playwright() as driver:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    browser=driver.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    for sample in [("member",320,"dark"),("admin",1280,"light"),("login",320,"light"),
                   ("guest",390,"dark"),("supervisor",390,"light"),("member",390,"light"),("supervisor",1440,"dark")]:
        check(browser,f"http://127.0.0.1:{server.server_port}/",*sample)
    browser.close()
    server.shutdown()
