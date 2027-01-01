
/* =====================================================
   00. SUPABASE CLOUD CONFIGURATION
   Replace these two placeholders with your Supabase
   Project URL and Publishable key. Never use a secret key.
===================================================== */

const SUPABASE_URL = https://wxpehpgepncnzozqdkau.supabase.co;
const SUPABASE_PUBLISHABLE_KEY = sb_publishable_sqhvpuzwb81PKw5Zkymhng_19gZr1uX;

const supabaseReady =
    window.supabase &&
    SUPABASE_URL.startsWith('https://') &&
    SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_');

const supabaseClient = supabaseReady
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)
    : null;

let cloudUser = null;
let cloudSyncTimer = null;
let cloudSyncBusy = false;
let cloudSyncAgain = false;
let cloudInitialized = false;

function setSyncStatus(message, mode = 'local') {
    const pill = document.getElementById('syncStatus');
    if (!pill) return;
    pill.textContent = `● ${message}`;
    pill.classList.toggle('sync-connected', mode === 'connected');
    pill.classList.toggle('sync-error', mode === 'error');
}

function setAccountMessage(message) {
    const el = document.getElementById('accountMessage');
    if (el) el.textContent = message;
}

function showAccountPanel(show = true) {
    document.getElementById('accountPanel')?.classList.toggle('hidden', !show);
}

function normalizeCloudRows(rows, table) {
    return (rows || []).map(row => {
        const item = {
            id: row.id,
            title: row.title,
            description: row.description || '',
            due: row.due || '',
            status: row.status || 'Planned'
        };
        if (table === 'goals') item.milestones = Array.isArray(row.milestones) ? row.milestones : [];
        return item;
    });
}

function cloudRows(table) {
    return (db[table] || []).map(item => {
        const row = {
            id: String(item.id),
            user_id: cloudUser.id,
            title: item.title || '',
            description: item.description || '',
            due: item.due || null,
            status: item.status || 'Planned',
            updated_at: new Date().toISOString()
        };
        if (table === 'goals') row.milestones = Array.isArray(item.milestones) ? item.milestones : [];
        return row;
    });
}

async function fetchCloudSnapshot() {
    const results = await Promise.all([
        supabaseClient.from('goals').select('*').eq('user_id', cloudUser.id),
        supabaseClient.from('projects').select('*').eq('user_id', cloudUser.id),
        supabaseClient.from('tasks').select('*').eq('user_id', cloudUser.id),
        supabaseClient.from('pcc_user_settings').select('roadmap').eq('user_id', cloudUser.id).maybeSingle()
    ]);
    const error = results.find(result => result.error)?.error;
    if (error) throw error;
    return {
        goals: normalizeCloudRows(results[0].data, 'goals'),
        projects: normalizeCloudRows(results[1].data, 'projects'),
        tasks: normalizeCloudRows(results[2].data, 'tasks'),
        roadmap: results[3].data?.roadmap
    };
}

async function uploadLocalSnapshot() {
    for (const table of ['goals', 'projects', 'tasks']) {
        const rows = cloudRows(table);
        if (rows.length) {
            const { error } = await supabaseClient.from(table).upsert(rows, { onConflict: 'id' });
            if (error) throw error;
        }
    }
    const { error } = await supabaseClient.from('pcc_user_settings').upsert({
        user_id: cloudUser.id,
        roadmap: roadmapData,
        updated_at: new Date().toISOString()
    }, { onConflict: 'user_id' });
    if (error) throw error;
}

async function syncLocalChanges() {
    if (!cloudUser || !cloudInitialized) return;
    if (cloudSyncBusy) {
        cloudSyncAgain = true;
        return;
    }
    cloudSyncBusy = true;
    setSyncStatus('SYNCING…', 'local');
    try {
        // Upsert current records. Deletes are sent explicitly by deleteCloudRecord().
        for (const table of ['goals', 'projects', 'tasks']) {
            const rows = cloudRows(table);
            if (rows.length) {
                const { error } = await supabaseClient.from(table).upsert(rows, { onConflict: 'id' });
                if (error) throw error;
            }
        }
        const { error } = await supabaseClient.from('pcc_user_settings').upsert({
            user_id: cloudUser.id,
            roadmap: roadmapData,
            updated_at: new Date().toISOString()
        }, { onConflict: 'user_id' });
        if (error) throw error;
        setSyncStatus('CLOUD SYNCED', 'connected');
        setAccountMessage(`Signed in as ${cloudUser.email}. Your latest changes are synced.`);
    } catch (error) {
        console.error('Cloud sync failed:', error);
        setSyncStatus('SYNC ERROR', 'error');
        setAccountMessage(`Sync failed: ${error.message || 'Please check your connection and try again.'}`);
    } finally {
        cloudSyncBusy = false;
        if (cloudSyncAgain) {
            cloudSyncAgain = false;
            syncLocalChanges();
        }
    }
}

function scheduleCloudSync() {
    if (!cloudUser || !cloudInitialized) return;
    clearTimeout(cloudSyncTimer);
    cloudSyncTimer = setTimeout(syncLocalChanges, 500);
}

async function deleteCloudRecord(table, id) {
    if (!cloudUser || !cloudInitialized) return;
    const { error } = await supabaseClient.from(table)
        .delete().eq('id', String(id)).eq('user_id', cloudUser.id);
    if (error) {
        console.error('Cloud delete failed:', error);
        setSyncStatus('SYNC ERROR', 'error');
        setAccountMessage(`Delete sync failed: ${error.message}`);
    } else {
        scheduleCloudSync();
    }
}

async function initializeCloudSession(session) {
    cloudUser = session?.user || null;
    const signIn = document.getElementById('signInBtn');
    const signUp = document.getElementById('signUpBtn');
    const signOut = document.getElementById('signOutBtn');

    if (!cloudUser) {
        cloudInitialized = false;
        if (signIn) signIn.classList.remove('hidden');
        if (signUp) signUp.classList.remove('hidden');
        if (signOut) signOut.classList.add('hidden');
        setSyncStatus('LOCAL MODE', 'local');
        setAccountMessage('Sign in to sync your command center across devices. Your current browser data remains available.');
        return;
    }

    if (signIn) signIn.classList.add('hidden');
    if (signUp) signUp.classList.add('hidden');
    if (signOut) signOut.classList.remove('hidden');
    setAccountMessage(`Connecting ${cloudUser.email}…`);
    setSyncStatus('CONNECTING…', 'local');

    try {
        const localHasData = ['goals', 'projects', 'tasks'].some(table => db[table].length) ||
            (localStorage.getItem(ROADMAP_KEY) !== null);
        const snapshot = await fetchCloudSnapshot();
        const cloudHasData = snapshot.goals.length || snapshot.projects.length || snapshot.tasks.length ||
            Array.isArray(snapshot.roadmap);

        if (!cloudHasData && localHasData) {
            // First account sync: import this browser's existing PCC data.
            await uploadLocalSnapshot();
        } else if (cloudHasData) {
            // Cloud is the shared source of truth on devices that already have cloud data.
            db = {
                goals: snapshot.goals,
                projects: snapshot.projects,
                tasks: snapshot.tasks
            };
            if (Array.isArray(snapshot.roadmap)) roadmapData = snapshot.roadmap;
            localStorage.setItem(KEY, JSON.stringify(db));
            localStorage.setItem(ROADMAP_KEY, JSON.stringify(roadmapData));
        } else {
            // Empty account: preserve the current default/local state and seed the cloud.
            await uploadLocalSnapshot();
        }

        cloudInitialized = true;
        save();
        saveRoadmap();
        render();
        setSyncStatus('CLOUD SYNCED', 'connected');
        setAccountMessage(`Signed in as ${cloudUser.email}. Changes will sync across your devices.`);
    } catch (error) {
        console.error('Cloud initialization failed:', error);
        cloudInitialized = false;
        setSyncStatus('SYNC ERROR', 'error');
        setAccountMessage(`Could not load cloud data: ${error.message || 'Please try again.'}`);
    }
}

function initializeAuthUI() {
    const accountBtn = document.getElementById('accountBtn');
    accountBtn?.addEventListener('click', () => showAccountPanel());
    document.getElementById('closeAccountPanel')?.addEventListener('click', () => showAccountPanel(false));

    document.getElementById('authForm')?.addEventListener('submit', async event => {
        event.preventDefault();
        if (!supabaseClient) {
            setAccountMessage('Supabase is not configured yet. Add your Project URL and Publishable key in app.js first.');
            return;
        }
        const email = document.getElementById('authEmail').value.trim();
        const password = document.getElementById('authPassword').value;
        setAccountMessage('Signing in…');
        const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
        if (error) setAccountMessage(error.message);
    });

    document.getElementById('signUpBtn')?.addEventListener('click', async () => {
        if (!supabaseClient) {
            setAccountMessage('Supabase is not configured yet. Add your Project URL and Publishable key in app.js first.');
            return;
        }
        const email = document.getElementById('authEmail').value.trim();
        const password = document.getElementById('authPassword').value;
        if (!email || password.length < 6) {
            setAccountMessage('Enter a valid email and a password with at least 6 characters.');
            return;
        }
        setAccountMessage('Creating account…');
        const { error } = await supabaseClient.auth.signUp({
            email,
            password,
            options: { emailRedirectTo: window.location.origin + window.location.pathname }
        });
        setAccountMessage(error ? error.message : 'Account request submitted. Check your email for the confirmation link, then sign in.');
    });

    document.getElementById('signOutBtn')?.addEventListener('click', async () => {
        const { error } = await supabaseClient.auth.signOut();
        if (error) setAccountMessage(error.message);
        else {
            cloudUser = null;
            cloudInitialized = false;
            setSyncStatus('LOCAL MODE', 'local');
            setAccountMessage('Signed out. This browser keeps its local copy.');
            document.getElementById('signInBtn')?.classList.remove('hidden');
            document.getElementById('signUpBtn')?.classList.remove('hidden');
            document.getElementById('signOutBtn')?.classList.add('hidden');
        }
    });

    if (!supabaseClient) {
        setAccountMessage('Add your Supabase Project URL and Publishable key in app.js to enable cloud sync.');
        setSyncStatus('SETUP REQUIRED', 'error');
        showAccountPanel(true);
        return;
    }

    supabaseClient.auth.getSession().then(({ data, error }) => {
        if (error) {
            setAccountMessage(error.message);
            return;
        }
        initializeCloudSession(data.session);
    });

    supabaseClient.auth.onAuthStateChange((_event, session) => {
        // Defer the async work to avoid blocking Supabase's auth event callback.
        setTimeout(() => initializeCloudSession(session), 0);
    });
}

/* =====================================================
   PERSONAL COMMAND CENTER
   Powered by AUTORUN Systems
===================================================== */


/* =====================================================
   01. DATABASE AND GLOBAL VARIABLES
===================================================== */

const KEY = 'autorun_pcc_v1';

let db = JSON.parse(
    localStorage.getItem(KEY) ||
    '{"goals":[],"projects":[],"tasks":[]}'
);

let current = 'overview';
let editId = null;

// Track expanded goals without changing saved database records
let expandedGoalIds = new Set();

let formType = null;
let parentGoalId = null;
let parentMilestoneId = null;


/* =====================================================
   02. DATABASE INITIALIZATION
===================================================== */

// Ensure old records remain compatible with new features.

db.goals = db.goals.map(goal => ({
    ...goal,
    milestones: Array.isArray(goal.milestones)
        ? goal.milestones
        : []
}));

db.projects = db.projects || [];
db.tasks = db.tasks || [];

const ROADMAP_KEY = 'autorun_pcc_roadmap_v1';

const defaultRoadmap = [
    {
        id: '2027',
        title: '2027 · Foundation and execution',
        label: 'Current planning year',
        description: 'Establish strong foundations and turn important plans into actual achievements.',
        priorities: [
            'Launch the official 5 Edge website.',
            'Start Backward Incline Blower fabrication.',
            'Establish air-conditioning brand partnerships.',
            'Develop the initial integrated-builder product portfolio.',
            'Complete the TESDA feasibility study and present it to partners.',
            'Establish a consistent PCC planning routine.'
        ]
    },
    {
        id: '2028',
        title: '2028 · Development and expansion',
        label: 'Future horizon',
        description: 'Expand business capabilities, improve operational systems, and develop sustainable operations.',
        priorities: [
            'Expand blower fabrication capabilities.',
            'Strengthen AC brand and supplier partnerships.',
            'Expand 5 Edge project and product portfolio.',
            'Proceed with TESDA implementation if approved.',
            'Develop AUTORUN engineering automation solutions.'
        ]
    },
    {
        id: '2029',
        title: '2029 · Consolidation and growth',
        label: 'Future horizon',
        description: 'Strengthen established businesses, improve profitability, and build a competitive market position.',
        priorities: [
            'Strengthen 5 Edge market presence.',
            'Improve manufacturing and fabrication capabilities.',
            'Expand MEP product distribution.',
            'Strengthen TESDA operations, subject to implementation.',
            'Develop long-term business and financial stability.'
        ]
    },
    {
        id: '2030-2031',
        title: '2030–2031 · Long-term direction',
        label: 'Future horizon',
        description: 'Build sustainable businesses, develop leadership capabilities, and establish long-term security.',
        priorities: [
            'Develop 5 Edge into a diversified engineering company.',
            'Explore larger manufacturing opportunities.',
            'Expand AUTORUN technology solutions.',
            'Strengthen leadership and organizational management.',
            'Build long-term investments and financial assets.',
            'Maintain a balanced family and personal life.'
        ]
    }
];

let roadmapData;

try {
    roadmapData = JSON.parse(
        localStorage.getItem(ROADMAP_KEY)
    ) || defaultRoadmap;
} catch (error) {
    roadmapData = defaultRoadmap;
}

function saveRoadmap() {
    localStorage.setItem(
        ROADMAP_KEY,
        JSON.stringify(roadmapData)
    );
    scheduleCloudSync();
}

/* =====================================================
   03. GENERAL HELPER FUNCTIONS
===================================================== */

const $ = selector => document.querySelector(selector);

const makeId = () =>
    crypto.randomUUID
        ? crypto.randomUUID()
        : Date.now().toString(36) + Math.random().toString(36).slice(2);

const save = () => {
    localStorage.setItem(KEY, JSON.stringify(db));
    scheduleCloudSync();
};

const esc = value =>
    String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[char]));

const fmt = date =>
    date
        ? new Date(date + 'T00:00:00').toLocaleDateString()
        : 'No target date';

function empty(message) {
    return `<div class="empty">${esc(message)}</div>`;
}

function stat(label, value, note) {
    return `
        <div class="stat">
            <label>${label}</label>
            <strong>${value}</strong>
            <em>${note}</em>
        </div>
    `;
}


/* =====================================================
   04. PROGRESS CALCULATIONS
===================================================== */

// Calculate checklist completion percentage.

function getChecklistProgress(milestone) {

    const checklist = milestone.checklist || [];

    if (checklist.length === 0) {
        return milestone.status === 'Completed' ? 100 : 0;
    }

    const completed = checklist.filter(item => item.done).length;

    return Math.round((completed / checklist.length) * 100);
}


// Calculate milestone progress.

function getMilestoneProgress(milestone) {
    return getChecklistProgress(milestone);
}


// Calculate overall goal progress.

function getGoalProgress(goal) {

    const milestones = goal.milestones || [];

    if (milestones.length === 0) return 0;

    const total = milestones.reduce(
        (sum, milestone) => sum + getMilestoneProgress(milestone),
        0
    );

    return Math.round(total / milestones.length);
}


// Display progress bar.

function progressBar(percent, color = '#f28a20') {
    return `
        <div class="progress-track">
            <div
                class="progress-fill"
                style="width:${percent}%; background:${color}">
            </div>
        </div>
    `;
}


/* =====================================================
   05. RECORD DISPLAY
===================================================== */

function item(record, type) {

    return `
        <div class="item">

            <div>
                <b>${esc(record.title)}</b>

                <small>
                    ${esc(record.description || '')}
                    ${record.due ? ' · Due ' + fmt(record.due) : ''}
                </small>
            </div>

            <div class="item-actions">

                <span class="tag">
                    ${esc(record.status || 'Planned')}
                </span>

                <button data-edit="${type}:${record.id}" title="Edit">
                    ✎
                </button>

                <button data-delete="${type}:${record.id}" title="Delete">
                    ×
                </button>

            </div>

        </div>
    `;
}


/* =====================================================
   06. GOAL AND MILESTONE DISPLAY
===================================================== */

function renderGoal(goal) {

    const milestones = goal.milestones || [];
    const goalProgress = getGoalProgress(goal);
    const isExpanded = expandedGoalIds.has(goal.id);

    const goalStatus =
        goalProgress === 100 && milestones.length > 0
            ? 'Completed'
            : goalProgress > 0
                ? 'In Progress'
                : goal.status || 'Planned';

    return `
        <article class="panel goal-card ${isExpanded ? 'expanded' : ''}">

            <div class="goal-summary">

                <button
                    type="button"
                    class="goal-toggle"
                    data-toggle-goal="${goal.id}"
                    aria-expanded="${isExpanded}"
                >

                    <span class="goal-chevron">
                        ${isExpanded ? '⌄' : '›'}
                    </span>

                    <span class="goal-summary-content">

                        <strong>${esc(goal.title)}</strong>

                        <small>
                            ${esc(goal.description || 'No description')}
                        </small>

                        <span class="goal-summary-meta">
                            ${goalStatus}
                            · ${milestones.length} milestone(s)
                            ${goal.due ? ' · Target: ' + fmt(goal.due) : ''}
                        </span>

                    </span>

                    <span class="goal-summary-progress">
                        ${goalProgress}%
                    </span>

                </button>

                <div class="item-actions goal-actions">

                    <button
                        data-edit="goals:${goal.id}"
                        title="Edit goal">
                        ✎
                    </button>

                    <button
                        data-delete="goals:${goal.id}"
                        title="Delete goal">
                        ×
                    </button>

                </div>

            </div>

            ${isExpanded ? `

                <div class="goal-details">

                    <div class="goal-progress">

                        <div class="progress-heading">
                            <b>Overall Progress</b>
                            <strong>${goalProgress}%</strong>
                        </div>

                        ${progressBar(goalProgress, '#16a36a')}

                    </div>

                    <div class="milestone-section">

                        <div class="toolbar">

                            <h3>Milestones</h3>

                            <button
                                class="outline"
                                data-add-milestone="${goal.id}">
                                + Add milestone
                            </button>

                        </div>

                        ${
                            milestones.length
                                ? milestones.map(milestone =>
                                    renderMilestone(goal, milestone)
                                ).join('')
                                : empty('No milestones yet. Add your first milestone.')
                        }

                    </div>

                </div>

            ` : ''}

        </article>
    `;
}


function renderMilestone(goal, milestone) {

    const checklist = milestone.checklist || [];
    const percent = getMilestoneProgress(milestone);

    const status =
        percent === 100 && checklist.length > 0
            ? 'Completed'
            : percent > 0
                ? 'In Progress'
                : milestone.status || 'Not Started';

    return `
        <section class="milestone-card">

            <!-- MILESTONE HEADER -->

            <div class="milestone-header">

                <div>
                    <b>${esc(milestone.title)}</b>

                    <small class="muted">
                        ${esc(milestone.description || '')}
                        ${milestone.due ? ' · Due ' + fmt(milestone.due) : ''}
                    </small>
                </div>

                <div class="item-actions">

                    <span class="tag">${status}</span>

                    <button
                        data-edit-milestone="${goal.id}:${milestone.id}"
                        title="Edit milestone">
                        ✎
                    </button>

                    <button
                        data-delete-milestone="${goal.id}:${milestone.id}"
                        title="Delete milestone">
                        ×
                    </button>

                </div>

            </div>


            <!-- MILESTONE PROGRESS -->

            <div class="progress-heading">
                <small>Milestone Progress</small>
                <strong>${percent}%</strong>
            </div>

            ${progressBar(percent)}


            <!-- CHECKLIST -->

            <div class="checklist-section">

                <div class="checklist-heading">

                    <b>Checklist</b>

                    <button
                        class="outline"
                        data-add-checklist="${goal.id}:${milestone.id}">
                        + Add task
                    </button>

                </div>

                ${
                    checklist.length
                        ? checklist.map(task => `
                            <div class="checklist-item">

                                <label>
                                    <input
                                        type="checkbox"
                                        data-checklist="${goal.id}:${milestone.id}:${task.id}"
                                        ${task.done ? 'checked' : ''}
                                    >

                                    <span class="${task.done ? 'completed-task' : ''}">
                                        ${esc(task.title)}
                                    </span>
                                </label>

                                <div class="item-actions">

                                    <button
                                        data-edit-checklist="${goal.id}:${milestone.id}:${task.id}"
                                        title="Edit task">
                                        ✎
                                    </button>

                                    <button
                                        data-delete-checklist="${goal.id}:${milestone.id}:${task.id}"
                                        title="Delete task">
                                        ×
                                    </button>

                                </div>

                            </div>
                        `).join('')
                        : empty('No checklist items yet.')
                }

                <small class="muted">
                    ${checklist.filter(task => task.done).length}
                    of ${checklist.length} tasks completed
                </small>

            </div>

        </section>
    `;
}


/* =====================================================
   07. MAIN PAGE RENDERING
===================================================== */

function render() {

    const names = {
        overview: 'Overview',
        goals: 'Goals',
        projects: 'Projects',
        tasks: 'Tasks',
        roadmap: 'Roadmap'
    };

    $('#pageTitle').textContent = names[current];


    /* -----------------------------------------------
       OVERVIEW
    ----------------------------------------------- */

    if (current === 'overview') {

        const all = [
            ...db.goals,
            ...db.projects,
            ...db.tasks
        ];

        const done = all.filter(
            record => record.status === 'Completed'
        ).length;

        $('#view').innerHTML = `

            <div class="welcome">

                <div>
                    <div class="eyebrow">
                        2027 + 3–5 YEAR ROADMAP
                    </div>

                    <h2>Welcome to your command center.</h2>

                    <div class="muted">
                        Plan deliberately. Execute consistently. Review progress.
                    </div>
                </div>

                <button class="primary" id="quickAdd">
                    + Quick task
                </button>

            </div>


            <div class="grid">

                ${stat('GOALS', db.goals.length, 'Strategic objectives')}

                ${stat('PROJECTS', db.projects.length, 'Initiatives')}

                ${stat(
                    'OPEN TASKS',
                    db.tasks.filter(x => x.status !== 'Completed').length,
                    'To be completed'
                )}

                ${stat('COMPLETED ITEMS', done, 'Across all modules')}

            </div>


            <div class="layout">

                <section class="panel">
                    <h3>Recent tasks</h3>

                    <div class="list">
                        ${
                            db.tasks.length
                                ? db.tasks.slice(-5).reverse()
                                    .map(x => item(x, 'tasks')).join('')
                                : empty('No tasks yet. Add your first task.')
                        }
                    </div>

                </section>


                <section class="panel">
                    <h3>Strategic focus</h3>

                    <div class="list">
                        ${
                            db.goals.length
                                ? db.goals.slice(0, 5)
                                    .map(x => item(x, 'goals')).join('')
                                : empty('Your goals will appear here.')
                        }
                    </div>

                </section>

            </div>

        `;

        $('#quickAdd').onclick = () => openForm('tasks');
    }


    /* -----------------------------------------------
       ROADMAP
    ----------------------------------------------- */

   else if (current === 'roadmap') {

    $('#view').innerHTML = `

        <div class="panel roadmap-panel">

            <div class="eyebrow">STRATEGIC HORIZON</div>

            <h2>2027 + 3–5 years</h2>

            <p class="muted">
                Organize your annual priorities, define your direction,
                and keep track of your long-term plans.
            </p>

            <div class="roadmap-list">

                ${roadmapData.map((year, index) => `

                    <details class="roadmap-year"
                        ${index === 0 ? 'open' : ''}>

                        <summary class="roadmap-summary">

                            <b>${esc(year.title)}</b>

                            <span class="tag">
                                ${esc(year.label)}
                            </span>

                        </summary>

                        <div class="roadmap-content">

                            <div class="roadmap-section-title">
                                Strategic Direction
                            </div>

                            <p class="muted roadmap-description">
                                ${esc(year.description)}
                            </p>

                            <div class="roadmap-heading">

                                <b>Annual Priorities</b>

                                <button class="outline"
                                    data-add-roadmap="${year.id}">
                                    + Add priority
                                </button>

                            </div>

                            <div class="roadmap-priorities">

                                ${year.priorities.map((priority, i) => `

                                    <div class="roadmap-priority">

                                        <span>
                                            ${esc(priority)}
                                        </span>

                                        <div class="item-actions">

                                            <button
                                                data-edit-roadmap="${year.id}:${i}"
                                                title="Edit priority">
                                                ✎
                                            </button>

                                            <button
                                                data-delete-roadmap="${year.id}:${i}"
                                                title="Delete priority">
                                                ×
                                            </button>

                                        </div>

                                    </div>

                                `).join('')}

                            </div>

                            <div class="roadmap-actions">

                                <button class="outline"
                                    data-edit-description="${year.id}">
                                    Edit strategic direction
                                </button>

                            </div>

                        </div>

                    </details>

                `).join('')}

            </div>

        </div>

    `;

    const view = $('#view');

    // Add priority
    view.querySelectorAll('[data-add-roadmap]').forEach(button => {

        button.onclick = () => {

            const year = roadmapData.find(
                x => x.id === button.dataset.addRoadmap
            );

            const value = prompt('Enter new priority:');

            if (value && value.trim()) {

                year.priorities.push(value.trim());

                saveRoadmap();
                render();
            }
        };

    });

    // Edit priority
    view.querySelectorAll('[data-edit-roadmap]').forEach(button => {

        button.onclick = () => {

            const [yearId, index] =
                button.dataset.editRoadmap.split(':');

            const year = roadmapData.find(x => x.id === yearId);

            const value = prompt(
                'Edit priority:',
                year.priorities[Number(index)]
            );

            if (value && value.trim()) {

                year.priorities[Number(index)] = value.trim();

                saveRoadmap();
                render();
            }
        };

    });

    // Delete priority
    view.querySelectorAll('[data-delete-roadmap]').forEach(button => {

        button.onclick = () => {

            const [yearId, index] =
                button.dataset.deleteRoadmap.split(':');

            const year = roadmapData.find(x => x.id === yearId);

            if (confirm('Delete this priority?')) {

                year.priorities.splice(Number(index), 1);

                saveRoadmap();
                render();
            }
        };

    });

    // Edit strategic direction
    view.querySelectorAll('[data-edit-description]').forEach(button => {

        button.onclick = () => {

            const year = roadmapData.find(
                x => x.id === button.dataset.editDescription
            );

            const value = prompt(
                'Edit strategic direction:',
                year.description
            );

            if (value !== null && value.trim()) {

                year.description = value.trim();

                saveRoadmap();
                render();
            }
        };

    });

}

    /* -----------------------------------------------
       GOALS
    ----------------------------------------------- */

    else if (current === 'goals') {

        $('#view').innerHTML = `

            <div class="toolbar">

                <div>
                    <h2>Goals</h2>
                    <div class="muted">
                        ${db.goals.length} records
                    </div>
                </div>

                <button class="primary" id="addBtn">
                    + Add goal
                </button>

            </div>


            <div class="list">

                ${
                    db.goals.length
                        ? db.goals.map(renderGoal).join('')
                        : empty('Nothing here yet. Add your first goal.')
                }

            </div>

        `;

        $('#addBtn').onclick = () => openForm('goals');
    }


    /* -----------------------------------------------
       PROJECTS AND TASKS
    ----------------------------------------------- */

    else {

        const labels = {
            projects: 'Project',
            tasks: 'Task'
        };

        const records = db[current];

        $('#view').innerHTML = `

            <div class="toolbar">

                <div>
                    <h2>${names[current]}</h2>
                    <div class="muted">${records.length} records</div>
                </div>

                <button class="primary" id="addBtn">
                    + Add ${labels[current].toLowerCase()}
                </button>

            </div>

            <div class="list">

                ${
                    records.length
                        ? records.map(x => item(x, current)).join('')
                        : empty('Nothing here yet. Use the button above to add your first record.')
                }

            </div>

        `;

        $('#addBtn').onclick = () => openForm(current);
    }


    /* -----------------------------------------------
       ATTACH EVENT HANDLERS
    ----------------------------------------------- */

    attachViewEvents();
}


/* =====================================================
   08. FORM MANAGEMENT
===================================================== */

function openForm(type, id = null, goalId = null, milestoneId = null) {

    editId = id;
    formType = type;

    parentGoalId = goalId;
    parentMilestoneId = milestoneId;

    let old = {};

    if (type === 'goals' || type === 'projects' || type === 'tasks') {
        old = id ? db[type].find(x => x.id === id) || {} : {};
    }

    if (type === 'milestones') {
        const goal = db.goals.find(x => x.id === goalId);
        old = id
            ? goal.milestones.find(x => x.id === id) || {}
            : {};
    }

    if (type === 'checklist') {
        const goal = db.goals.find(x => x.id === goalId);
        const milestone = goal.milestones.find(x => x.id === milestoneId);

        old = id
            ? milestone.checklist.find(x => x.id === id) || {}
            : {};
    }


    const labels = {
        goals: 'Goal',
        projects: 'Project',
        tasks: 'Task',
        milestones: 'Milestone',
        checklist: 'Checklist Item'
    };

    const label = labels[type];

    $('#formTitle').textContent =
        (id ? 'Edit ' : 'Add ') + label;


    /* -----------------------------------------------
       CHECKLIST ITEM FORM
    ----------------------------------------------- */

    if (type === 'checklist') {

        $('#fields').innerHTML = `

            <div class="field">
                <label>Checklist Item</label>

                <input
                    name="title"
                    required
                    maxlength="150"
                    value="${esc(old.title || '')}"
                    placeholder="Enter checklist item"
                >
            </div>

        `;
    }


    /* -----------------------------------------------
       MILESTONE FORM
    ----------------------------------------------- */

    else if (type === 'milestones') {

        $('#fields').innerHTML = `

            <div class="field">
                <label>Milestone Title</label>

                <input
                    name="title"
                    required
                    maxlength="150"
                    value="${esc(old.title || '')}"
                    placeholder="Enter milestone title"
                >
            </div>


            <div class="field">
                <label>Description / Notes</label>

                <textarea name="description"
                    placeholder="Add milestone details...">${esc(old.description || '')}</textarea>
            </div>


            <div class="field">
                <label>Target Date</label>

                <input
                    type="date"
                    name="due"
                    value="${esc(old.due || '')}"
                >
            </div>

        `;
    }


    /* -----------------------------------------------
       GOAL, PROJECT AND TASK FORMS
    ----------------------------------------------- */

    else {

        $('#fields').innerHTML = `

            <div class="field">
                <label>Title</label>

                <input
                    name="title"
                    required
                    maxlength="100"
                    value="${esc(old.title || '')}"
                    placeholder="Enter ${label.toLowerCase()} title"
                >
            </div>


            <div class="field">
                <label>Description / Notes</label>

                <textarea name="description"
                    placeholder="Add details...">${esc(old.description || '')}</textarea>
            </div>


            <div class="field">
                <label>
                    ${type === 'tasks' ? 'Due date' : 'Target date'}
                </label>

                <input
                    type="date"
                    name="due"
                    value="${esc(old.due || '')}"
                >
            </div>


            <div class="field">
                <label>Status</label>

                <select name="status">

                    ${
                        ['Planned', 'In Progress', 'On Hold', 'Completed']
                            .map(status => `
                                <option ${old.status === status ? 'selected' : ''}>
                                    ${status}
                                </option>
                            `).join('')
                    }

                </select>
            </div>

        `;
    }

    $('#modal').classList.remove('hidden');
}


/* =====================================================
   09. SAVE FORM DATA
===================================================== */

$('#entryForm').onsubmit = event => {

    event.preventDefault();

    const form = new FormData(event.target);

    const title = form.get('title').trim();

    if (!title) return;


    /* -----------------------------------------------
       SAVE CHECKLIST ITEM
    ----------------------------------------------- */

    if (formType === 'checklist') {

        const goal = db.goals.find(x => x.id === parentGoalId);

        const milestone = goal.milestones.find(
            x => x.id === parentMilestoneId
        );

        if (editId) {

            milestone.checklist = milestone.checklist.map(task =>
                task.id === editId
                    ? { ...task, title }
                    : task
            );

        } else {

            milestone.checklist.push({
                id: makeId(),
                title,
                done: false
            });

        }
    }


    /* -----------------------------------------------
       SAVE MILESTONE
    ----------------------------------------------- */

    else if (formType === 'milestones') {

        const goal = db.goals.find(x => x.id === parentGoalId);

        const milestoneData = {
            title,
            description: form.get('description').trim(),
            due: form.get('due')
        };

        if (editId) {

            goal.milestones = goal.milestones.map(milestone =>
                milestone.id === editId
                    ? { ...milestone, ...milestoneData }
                    : milestone
            );

        } else {

            goal.milestones.push({
                id: makeId(),
                ...milestoneData,
                status: 'Not Started',
                checklist: []
            });

        }
    }


    /* -----------------------------------------------
       SAVE GOAL, PROJECT OR TASK
    ----------------------------------------------- */

    else {

        if (!['goals', 'projects', 'tasks'].includes(formType)) {
            return;
        }

      const existingRecord = editId
            ? db[formType].find(old => old.id === editId) || {}
            : {};

        const record = {
            ...existingRecord,
            id: editId || makeId(),
            title,
            description: form.get('description').trim(),
            due: form.get('due'),
            status: form.get('status'),

            ...(formType === 'goals'
                ? {
                    milestones: existingRecord.milestones || []
                }
                : {})
        };

        if (editId) {

            db[formType] = db[formType].map(old =>
                old.id === editId ? record : old
            );

        } else {

            db[formType].push(record);

        }
    }


    save();
    close();
    render();
};


/* =====================================================
   10. CLOSE FORM
===================================================== */

function close() {

    $('#modal').classList.add('hidden');

    editId = null;
    formType = null;

    parentGoalId = null;
    parentMilestoneId = null;

    $('#entryForm').reset();
}

$('#closeModal').onclick = close;
$('#cancelBtn').onclick = close;


/* =====================================================
   11. GOAL AND MILESTONE ACTIONS
===================================================== */

function attachViewEvents() {

    const view = $('#view');
      // Expand / Collapse Goals

    view.querySelectorAll('[data-toggle-goal]').forEach(button => {

        button.onclick = () => {

            const goalId = button.dataset.toggleGoal;

            if (expandedGoalIds.has(goalId)) {
                expandedGoalIds.delete(goalId);
            } else {
                expandedGoalIds.add(goalId);
            }

            render();

        };

    });

    // Add milestone

    view.querySelectorAll('[data-add-milestone]').forEach(button => {

        button.onclick = () => {
            openForm('milestones', null, button.dataset.addMilestone);
        };

    });


    // Edit milestone

    view.querySelectorAll('[data-edit-milestone]').forEach(button => {

        button.onclick = () => {

            const [goalId, milestoneId] =
                button.dataset.editMilestone.split(':');

            openForm('milestones', milestoneId, goalId);
        };

    });


    // Delete milestone

    view.querySelectorAll('[data-delete-milestone]').forEach(button => {

        button.onclick = () => {

            const [goalId, milestoneId] =
                button.dataset.deleteMilestone.split(':');

            const goal = db.goals.find(x => x.id === goalId);

            if (confirm('Delete this milestone and its checklist?')) {

                goal.milestones = goal.milestones.filter(
                    x => x.id !== milestoneId
                );

                save();
                render();
            }
        };

    });


    // Add checklist item

    view.querySelectorAll('[data-add-checklist]').forEach(button => {

        button.onclick = () => {

            const [goalId, milestoneId] =
                button.dataset.addChecklist.split(':');

            openForm('checklist', null, goalId, milestoneId);
        };

    });


    // Edit checklist item

    view.querySelectorAll('[data-edit-checklist]').forEach(button => {

        button.onclick = () => {

            const [goalId, milestoneId, taskId] =
                button.dataset.editChecklist.split(':');

            openForm('checklist', taskId, goalId, milestoneId);
        };

    });


    // Delete checklist item

    view.querySelectorAll('[data-delete-checklist]').forEach(button => {

        button.onclick = () => {

            const [goalId, milestoneId, taskId] =
                button.dataset.deleteChecklist.split(':');

            const goal = db.goals.find(x => x.id === goalId);

            const milestone = goal.milestones.find(
                x => x.id === milestoneId
            );

            if (confirm('Delete this checklist item?')) {

                milestone.checklist = milestone.checklist.filter(
                    x => x.id !== taskId
                );

                save();
                render();
            }
        };

    });


    // Mark checklist item complete / incomplete

    view.querySelectorAll('[data-checklist]').forEach(input => {

        input.onchange = () => {

            const [goalId, milestoneId, taskId] =
                input.dataset.checklist.split(':');

            const goal = db.goals.find(x => x.id === goalId);

            const milestone = goal.milestones.find(
                x => x.id === milestoneId
            );

            const task = milestone.checklist.find(
                x => x.id === taskId
            );

            task.done = input.checked;

            save();
            render();
        };

    });


    // Edit existing records

    view.querySelectorAll('[data-edit]').forEach(button => {

        button.onclick = () => {

            const [type, id] = button.dataset.edit.split(':');

            openForm(type, id);
        };

    });


    // Delete existing records

    view.querySelectorAll('[data-delete]').forEach(button => {

        button.onclick = () => {

            const [type, id] = button.dataset.delete.split(':');

            if (confirm('Delete this item?')) {

                db[type] = db[type].filter(x => x.id !== id);

                deleteCloudRecord(type, id);
                save();
                render();
            }

        };

    });

}


/* =====================================================
   12. MAIN NAVIGATION
===================================================== */

$('#nav').querySelectorAll('[data-view]').forEach(button => {

    button.onclick = () => {

        current = button.dataset.view;

        $('#nav .active')?.classList.remove('active');

        button.classList.add('active');

        render();
    };

});


/* =====================================================
   13. EXPORT DATABASE BACKUP
===================================================== */

$('#exportBtn').onclick = () => {

    const blob = new Blob(
        [JSON.stringify({ ...db, roadmap: roadmapData, exportedAt: new Date().toISOString() }, null, 2)],
        { type: 'application/json' }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');

    link.href = url;
    link.download = 'personal-command-center-backup.json';

    link.click();

    URL.revokeObjectURL(url);
};


/* =====================================================
   14. INITIALIZE APPLICATION
===================================================== */

save();
render();
initializeAuthUI();
