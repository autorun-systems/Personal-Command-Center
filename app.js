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

            <div class="panel">

                <div class="eyebrow">STRATEGIC HORIZON</div>

                <h2>2027 + 3–5 years</h2>

                <p class="muted">
                    Use this roadmap to organize annual priorities.
                    These are planning periods, not pre-filled commitments.
                </p>

                <div class="list">

                    ${
                        [
                            '2027 · Foundation and execution',
                            '2028 · Development and expansion',
                            '2029 · Consolidation and growth',
                            '2030–2031 · Long-term direction'
                        ].map((text, index) => `
                            <div class="item">
                                <b>${text}</b>
                                <span class="tag">
                                    ${index === 0 ? 'Current planning year' : 'Future horizon'}
                                </span>
                            </div>
                        `).join('')
                    }

                </div>

            </div>

        `;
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
        [JSON.stringify(db, null, 2)],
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
