import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import {compactRows} from './metric-context.js';
import {parseReport, summarize} from './report-model.js';
import {listScrollHeight, selectEntries} from './widget-model.js';

const read = name => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');
const source = read('extension.js');
const viewSource = read('entry-view.js');
const helper = viewSource.match(/\r?\nexport function verticalBox\([^)]*\) \{\r?\n[\s\S]*?\r?\n\}\r?\n/);
assert.ok(helper, 'vertical layouts must handle both Shell property names');
for (const other of [source, viewSource.replace(helper[0], ''), read('desktop-widget.js')])
    assert.doesNotMatch(other, /\b(?:orientation|vertical)\s*:/);

// Execute the actual helper against each API shape. Unsupported properties
// throw, as GJS does, and the caller's layout properties must survive.
for (const modern of [false, true]) {
    const result = runInNewContext(`${helper[0].replace('export ', '')}\nverticalBox({x_expand: true});`, {
        HAS_ORIENTATION: modern,
        Clutter: {Orientation: {VERTICAL: 1}},
        St: {BoxLayout: class {
            constructor(props) {
                assert.ok(!((modern ? 'vertical' : 'orientation') in props));
                Object.assign(this, props);
            }
        }},
    });
    assert.equal(result.x_expand, true);
    assert.equal(modern ? result.orientation : result.vertical, modern ? 1 : true);
}

// The top bar swaps its label for an icon when there is nothing to draw. That
// only holds if every panel write goes through the helper that makes the swap.
const panelWrites = source.match(/\b_label\.clutter_text\.set_markup\(/g) ?? [];
assert.equal(panelWrites.length, 1, 'top-bar markup must go through _setPanelMarkup');
assert.match(source, /\n {4}_setPanelMarkup\(markup\) \{\n[\s\S]*?this\._label\.clutter_text\.set_markup\(markup\);/);

// Every vendor switch off in prefs stores vendor='', and the panel must agree:
// no indicators at all, not a silent Anthropic fallback. The gschema default
// stays 'anthropic', so only an explicit choice produces the empty list.
const vendorsSrc = source.match(/\n {4}_vendors\(\) \{\n[\s\S]*?\n {4}\}/);
assert.ok(vendorsSrc, 'extension.js must keep a _vendors()');
assert.doesNotMatch(vendorsSrc[0], /'anthropic'/, 'an empty vendor list must not fall back to anthropic');
const Extension = runInNewContext(`(class { ${vendorsSrc[0]} })`, {});
const ext = new Extension();
// Cross-realm arrays fail deepStrictEqual prototype checks; re-home them.
const vendorsOf = s => {
    ext._settings = {get_string: () => s};
    return [...ext._vendors()];
};
assert.deepEqual(vendorsOf(''), []);
assert.deepEqual(vendorsOf('anthropic, openai ,anthropic'), ['anthropic', 'openai']);

// The brand mark is prepended in _init, so the empty-markup state must not
// assign the same gicon to _icon too — that drew two identical marks side by
// side. The icon slot is the generic stand-in for vendors with no mark file.
assert.doesNotMatch(source, /this\._icon\.gicon\s*=/,
    'the empty-bar state must not re-assign the prepended brand mark to _icon');
assert.match(source, /this\._icon\.icon_name = 'application-x-executable-symbolic'/,
    'the no-mark fallback icon stays');

test('submenu restoration disables animation on GNOME 45-51', () => {
    assert.ok(source.includes("import * as Config from 'resource:///org/gnome/shell/misc/config.js';"),
        'submenu restoration must select the running Shell animation API');
    const instant = source.match(/\r?\nfunction openSubmenuInstantly\([^)]*\) \{\r?\n[\s\S]*?\r?\n\}\r?\n/);
    assert.ok(instant, 'provider submenus need the Shell animation adapter');
    for (const version of ['45', '46', '47', '48', '49', '50', '51.0', '51.1', '51.1-arch']) {
        const modern = parseInt(version, 10) >= 51;
        const menu = modern
            ? {open({animate = true} = {}) { this.animates = animate; }}
            : {open(animate) { this.animates = Boolean(animate); }};
        // The other API's argument silently requests animation, not an error.
        menu.open(modern ? false : {animate: false});
        assert.equal(menu.animates, true);
        runInNewContext(`${instant[0]}\nopenSubmenuInstantly(menu);`, {
            Config: {PACKAGE_VERSION: version}, menu,
        });
        assert.equal(menu.animates, false, `${version} must restore without animation`);
    }
});

test('provider overview keeps standalone actions before data loads', () => {
    const build = source.match(/\n {4}_buildMenu\(\) \{\n[\s\S]*?\n {4}\}/);
    assert.ok(build);
    const Menu = runInNewContext(`(class { ${build[0]} })`, {
        St: {
            PolicyType: {NEVER: 0, AUTOMATIC: 1},
            ScrollView: class { constructor(props) { Object.assign(this, props); } },
        },
        PopupMenu: {
            PopupSeparatorMenuItem: class {},
            PopupMenuSection: class { constructor() { this.box = {}; } },
        },
    });
    const view = new Menu();
    const actions = new Map();
    const items = [];
    const calls = [];
    view.menu = {
        addMenuItem: item => items.push(item),
        addAction: (name, callback) => actions.set(name, callback),
    };
    view._refresh = () => calls.push('panel');
    view._refreshReport = () => calls.push('report');
    view._openTui = () => calls.push('tui');
    view._openPrefs = () => calls.push('settings');
    view._paintReport = report => assert.equal(report, null);
    view._buildMenu();
    assert.equal(items[1], view._providers);
    assert.equal(view._providers.actor.child, view._providers.box);
    assert.equal(view._providers.actor._delegate, view._providers);
    assert.equal(view._providers.actor.hscrollbar_policy, 0);
    assert.equal(view._providers.actor.vscrollbar_policy, 1);
    assert.deepEqual([...actions.keys()], ['Refresh now', 'Open TUI', 'Settings']);
    for (const action of actions.values())
        action();
    assert.deepEqual(calls, ['panel', 'report', 'tui', 'settings']);
});

test('initial provider menu uses the primary monitor without measuring a detached indicator', () => {
    const paint = source.match(/\n {4}_paintReport\(report\) \{\n[\s\S]*?\n {4}\}/);
    assert.ok(paint);
    const layoutManager = {
        primaryMonitor: {height: 900},
        findMonitorForActor: () => assert.fail('must not measure an indicator outside the stage'),
    };
    const theme = {scale_factor: 1};
    const View = runInNewContext(`(class { ${paint[0]} })`, {
        global: {stage: {get_key_focus: () => null}},
        St: {ThemeContext: {get_for_stage: () => theme}},
        Main: {layoutManager},
    });
    const view = new View();
    view.get_stage = () => null;
    view._providerItems = new Map();
    view._providers = {box: {vadjustment: {value: 0}}, actor: {}, removeAll() {}};
    view._message = () => {};

    view._paintReport(null);
    assert.equal(view._providers.actor.style, 'max-height: 540px;');
    theme.scale_factor = 2;
    view._paintReport(null);
    assert.equal(view._providers.actor.style, 'max-height: 270px;',
        'monitor pixels must be converted to CSS pixels on scaled displays');
    layoutManager.primaryMonitor = null;
    view._paintReport(null);
    assert.equal(view._providers.actor.style, 'max-height: 480px;');
});

test('report refresh preserves provider order, open submenu, focus and scroll', () => {
    const paint = source.match(/\n {4}_paintReport\(report\) \{\n[\s\S]*?\n {4}\}/);
    assert.ok(paint);
    const instant = source.match(/\r?\nfunction openSubmenuInstantly\([^)]*\) \{\r?\n[\s\S]*?\r?\n\}\r?\n/);
    assert.ok(instant);
    const focus = {};
    const View = runInNewContext(`${instant[0]}\n(class { ${paint[0]} })`, {
        Config: {PACKAGE_VERSION: '51.1'},
        global: {stage: {get_key_focus: () => focus}},
        St: {ThemeContext: {get_for_stage: () => ({scale_factor: 1})}},
        Main: {layoutManager: {primaryMonitor: {height: 900}, findMonitorForActor: () => ({height: 1000})}},
    });
    const view = new View();
    view.get_stage = () => ({});
    const oldItem = {active: true, menu: {isOpen: true, actor: {contains: () => true}}};
    view._providerItems = new Map([['claude', oldItem]]);
    const adjustment = {value: 45};
    let rows = [];
    const messages = [];
    view._providers = {
        box: {vadjustment: adjustment}, actor: {},
        removeAll() { rows = []; adjustment.value = 0; },
        addMenuItem: item => rows.push(item),
    };
    view._colors = () => ({});
    view._message = (_menu, text) => messages.push(text);
    view._providerMenu = entry => ({
        id: entry.id,
        menu: {
            isOpen: false, actor: {contains: () => false},
            open({animate}) { this.isOpen = true; this.animates = animate; },
        },
        grab_key_focus() { this.focused = true; },
    });
    view._paintReport({ok: true, entries: [{id: 'codex'}, {id: 'claude'}, {id: 'gemini'}]});
    assert.deepEqual(rows.map(row => row.id), ['codex', 'claude', 'gemini']);
    assert.equal(oldItem.active, false);
    assert.equal(view._providerItems.get('claude').menu.isOpen, true);
    assert.equal(view._providerItems.get('claude').menu.animates, false);
    assert.equal(view._providerItems.get('claude').focused, true);
    assert.equal(adjustment.value, 45);
    assert.equal(view._providers.actor.style, 'max-height: 600px;');
    view._paintReport({ok: true, entries: [{id: 'codex'}]});
    assert.deepEqual([...view._providerItems.keys()], ['codex']);
    assert.equal(view._providerItems.get('codex').menu.isOpen, false);
    view._paintReport({ok: true, entries: []});
    assert.equal(messages.pop(), 'No providers enabled');
    view._paintReport({ok: false, error: 'invalid report'});
    assert.equal(messages.pop(), 'invalid report');
});

// The provider overview keeps the existing appearance settings live.
for (const key of ['menu-summary-style', 'menu-show-icons', 'menu-compact', 'menu-expand-providers']) {
    assert.match(source, new RegExp(`get_(?:string|boolean)\\('${key}'\\)`),
        `${key} must still affect the provider menu`);
    assert.match(source, new RegExp(`'${key}'`),
        `${key} must trigger an immediate redraw`);
}

// Run the actual menu and desktop paint paths with inert St actors.
class Widget {
    children = [];
    clutter_text = {};
    constructor(props) { Object.assign(this, props); }
    add_child(child) { this.children.push(child); }
    get_children() { return this.children; }
    remove_child(child) { this.children.splice(this.children.indexOf(child), 1); }
    insert_child_at_index(child, index) { this.children.splice(index, 0, child); }
    has_style_class_name(name) { return this.style_class?.split(/\s+/).includes(name); }
    add_style_class_name(name) { this.style_class = `${this.style_class ?? ''} ${name}`.trim(); }
    destroy_all_children() { this.children.length = 0; }
    set_style_class_name(name) { this.style_class = name; }
    connect(signal, handler) { this[signal] = handler; }
}
// A native submenu item: its own actor holds the icon slot when icons are on,
// the label and the expander; a flyout menu receives the details.
class SubmenuItem extends Widget {
    constructor(title, icons) {
        super({label: new Widget({text: title}), menu: new Widget(), actor: new Widget()});
        this.icon = new Widget();
        this.menu.addMenuItem = item => this.menu.children.push(item);
        if (icons)
            this.actor.children.push(this.icon);
        this.actor.children.push(this.label, new Widget({style_class: 'popup-menu-item-expander'}));
    }
    get_children() { return this.actor.children; }
    remove_child(child) { this.actor.children.splice(this.actor.children.indexOf(child), 1); }
    insert_child_at_index(child, index) { this.actor.children.splice(index, 0, child); }
    add_style_class_name(name) { this.actor.add_style_class_name(name); }
    has_style_class_name(name) { return this.actor.has_style_class_name(name); }
}
// A menu section is its own box: items are added as actors.
class Section extends Widget {
    constructor() {
        super({vadjustment: {value: 0}});
        this.box = this;
        this.actor = this;
    }
    addMenuItem(item) { this.children.push(item.actor ?? item); }
    removeAll() { this.children.length = 0; }
}
class ScrollView extends Widget {
    vadjustment = {
        value: 0, upper: 0, page_size: 0, handler: null,
        connect(signal, fn) { assert.equal(signal, 'changed'); this.handler = fn; return 1; },
        disconnect(id) { assert.equal(id, 1); this.handler = null; },
    };
    get_preferred_height() { return [0, this.natural_height ?? 900]; }
    set_height(value) { this.natural_height = value; this.natural_height_set = value !== -1; }
}
const noImports = source => source.replace(/^import [\s\S]*?;\n/gm, '').replace(/^export (?:default )?/gm, '');
const runtime = {
    GObject: {Object: {find_property: () => ({})}, registerClass: value => value},
    St: {BoxLayout: Widget, Label: Widget, Button: Widget, Icon: Widget, ScrollView, Widget,
        PolicyType: {}, ThemeContext: {get_for_stage: () => ({scale_factor: 1})}},
    Clutter: {ActorAlign: {}, Orientation: {}},
    Pango: {WrapMode: {}, EllipsizeMode: {}},
    PanelMenu: {Button: class {}},
    PopupMenu: {PopupMenuSection: Section, PopupSubMenuMenuItem: SubmenuItem,
        PopupSeparatorMenuItem: Widget},
    Extension: class {},
    Config: {PACKAGE_VERSION: '51.1'},
    global: {stage: {get_key_focus: () => null}},
    Main: {layoutManager: {primaryMonitor: {height: 1000}, findMonitorForActor: () => null}},
    compactRows,
    selectEntries,
    summarize,
    listScrollHeight,
    Date: {now: () => 120000},
};
const [Menu, Desktop] = runInNewContext(
    [viewSource, source, read('desktop-widget.js')].map(noImports).join('\n') +
        '\n[Indicator, DesktopWidget];', runtime);
const report = parseReport(JSON.stringify({entries: [
    {id: 'custom:example@work', display_name: 'Work', plan: 'Pro', stale: true,
        sections: [{type: 'metric', label: 'Quota', percent: 42},
            {type: 'block', label: 'Breakdown', body: ['Example details']}]},
    {id: 'custom:example@home', display_name: 'Home', stale: 'true', sections: []},
    {id: 'custom:example@lab', display_name: 'Lab', error: 'No API key', sections: []},
]}));
const texts = actor => [actor.text, ...actor.children.flatMap(texts)].filter(Boolean);

// The menu lists every provider with its summary; details sit in the submenu.
test('provider menu shows summaries inline and shared details in the submenu', () => {
    const view = Object.assign(Object.create(Menu.prototype), {
        _settings: {get_boolean: key => key === 'menu-compact', get_string: () => 'bars'},
        _markIcon: () => null,
        _colors: () => ({low: '#98c379'}),
        _panelError: '',
        _providerItems: new Map(),
        _providers: new Section(),
        get_stage: () => ({}),
    });
    view._paintReport(report);
    const items = [...view._providerItems.values()];
    assert.deepEqual(items.map(item => item.label.text),
        ['Work · Pro · Cached', 'Home', 'Lab · Error']);
    assert.ok(items.every(item => item.has_style_class_name('aiub-provider')
        && item.has_style_class_name('aiub-compact')), 'compact spacing applies to provider rows');
    const [work, home, lab] = items;
    assert.deepEqual(texts(work.actor).slice(0, 3), ['Work · Pro · Cached', 'Quota', '42%'],
        'the summary stays visible beside the provider title');
    assert.equal(texts(work.actor).includes('Example details'), false, 'blocks stay in the submenu');
    assert.match(work.accessible_name, /^Work · Pro · Cached\. Quota: 42%/);
    const details = texts(work.menu);
    assert.ok(details.includes('USAGE & BALANCE') && details.includes('Example details'),
        'the submenu reuses the shared provider rendering');
    assert.equal(work.menu.children[0].actor.children[0].style_class, 'aiub-details');
    assert.deepEqual(texts(home.actor).slice(0, 2), ['Home', 'No usage data reported']);
    assert.ok(texts(lab.menu).includes('No API key'), 'the error message sits in the submenu');
    assert.match(lab.accessible_name, /^Lab · Error$/);
});

test('expand all providers shows every usage row instead of two', () => {
    const wide = parseReport(JSON.stringify({entries: [{id: 'custom:example@work',
        display_name: 'Work', sections: [
            {type: 'metric', label: 'Session', percent: 10},
            {type: 'metric', label: 'Weekly', percent: 20},
            {type: 'metric', label: 'Extra', percent: 30},
        ]}]}));
    const paint = expand => {
        const view = Object.assign(Object.create(Menu.prototype), {
            _settings: {
                get_boolean: key => key === expand,
                get_string: () => 'values',
            },
            _markIcon: () => null,
            _colors: () => ({}),
            _panelError: '',
            _providerItems: new Map(),
            _providers: new Section(),
            get_stage: () => ({}),
        });
        view._paintReport(wide);
        return texts([...view._providerItems.values()][0].actor);
    };
    assert.deepEqual(paint('menu-compact').slice(1), ['Session', '10%', 'Weekly', '20%', '+1 more']);
    assert.deepEqual(paint('menu-expand-providers').slice(1),
        ['Session', '10%', 'Weekly', '20%', 'Extra', '30%']);
});

// Report states replace the list but keep the section available.
test('report states replace the provider list without dropping the panel error', () => {
    const view = Object.assign(Object.create(Menu.prototype), {
        _panelError: 'Could not refresh',
        _settings: {get_boolean: () => false, get_string: () => 'values'},
        _markIcon: () => null,
        _colors: () => ({}),
        _providerItems: new Map(),
        _providers: new Section(),
        get_stage: () => null,
    });
    const listed = () => texts(view._providers.actor);
    view._paintReport(report);
    assert.deepEqual(listed().slice(0, 1), ['Top bar: Could not refresh']);
    view._paintReport(null);
    assert.deepEqual(listed(), ['Top bar: Could not refresh', 'Loading…']);
    view._paintReport({ok: false, error: 'Report failed', entries: []});
    assert.deepEqual(listed(), ['Top bar: Could not refresh', 'Report failed']);
    view._panelError = '';
    view._paintReport({ok: true, entries: []});
    assert.deepEqual(listed(), ['No providers enabled']);
    assert.equal(view._providers.actor.style, 'max-height: 600px;');
});

test('desktop widget keeps provider tabs, header and hidden details', () => {
    const view = Object.assign(Object.create(Desktop.prototype), {
        _card: new Widget(),
        _settings: {get_boolean: key => key === 'menu-compact', get_string: () => ''},
        _queuePosition: () => {},
        _tab: 'custom:example@work',
        _reportAt: 120000,
    });
    const panel = view._card;
    const paint = value => { view._report = value; view._paint(); };
    const header = () => panel.children.find(child => child.style_class === 'aiub-header');
    const select = id => { view._tab = id; paint(report); };
    paint(report);
    assert.match(panel.style_class, /\baiub-compact\b/);
    assert.deepEqual(texts(header()), ['Work', 'PRO', 'Cached', '42%']);
    assert.equal(texts(panel).includes('Example details'), false, 'desktop details stay hidden');
    select('custom:example@home');
    assert.deepEqual(texts(header()), ['Home']);
    select('custom:example@lab');
    assert.deepEqual(texts(header()), ['Lab']);
    assert.ok(texts(panel).includes('No API key'));
    paint({ok: false, error: 'Report failed', entries: []});
    assert.deepEqual(texts(panel), ['Report failed']);
});

const listView = Object.assign(Object.create(Desktop.prototype), {
    _card: new Widget(),
    _report: report,
    _settings: {
        get_boolean: () => false,
        get_string: key => key === 'widget-layout' ? 'list' : '',
    },
    _queuePosition: () => {},
});
listView._paint();
const firstScroll = listView._scroll;
assert.ok(firstScroll instanceof ScrollView);
assert.equal(listView._card.children.length, 2, 'the first header stays above the list');
assert.deepEqual(texts(firstScroll.child).filter(text => text === 'Home' || text === 'Lab'),
    ['Home', 'Lab'], 'later headlines follow the configured order');
assert.equal(firstScroll.child.children.filter(actor => actor.style_class === 'aiub-desktop-separator').length, 2);

firstScroll.vadjustment.value = 250;
listView._paint(true);
const repainted = listView._scroll;
assert.notEqual(repainted, firstScroll);
repainted.child.get_preferred_height = () => [0, 900];
listView._card.get_preferred_height = () => [0, repainted.get_preferred_height()[1] + 100];
listView._fitList(500, 30, 1);
assert.equal(repainted.natural_height, 340);
const scroll = repainted.vadjustment;
scroll.page_size = scroll.upper = 900;
scroll.handler?.();
assert.equal(scroll.value, 0, 'do not restore into an unbounded temporary allocation');
scroll.page_size = 340;
scroll.handler?.();
assert.equal(scroll.value, 250, 'restore the old offset once the viewport can scroll');
assert.equal(scroll.handler, null, 'future layout changes must not reset manual scrolling');

const prefsSource = readFileSync(new URL('./prefs.js', import.meta.url), 'utf8');
assert.match(prefsSource, /vendorList = \[[^\]]*'supergrok'/s,
    'SuperGrok must be available in the top-bar provider switches');
