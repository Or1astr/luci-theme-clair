// SPDX-License-Identifier: Apache-2.0
// The standalone export contains rendered text and rows only. Replay the
// visible filtering and sorting on these examples, never an action button.
(() => {
    'use strict';
    const header = '#view[data-cl-inspect] .ci-list th[data-sortable-row]';
    const collator = new Intl.Collator(document.documentElement.lang, {numeric:true, sensitivity:'base'});
    function filter(event) {
        const box = event.target.closest('#view[data-cl-inspect="logs"] #content_syslog');
        if (!box || !event.target.matches('input,select')) return;
        const get = id => box.querySelector('#'+id);
        const log = get('syslog');
        if (!log) return;
        const text = get('logTextFilter')?.value || '';
        const exclude = get('invertLogTextSearch')?.checked;
        const severity = get('logSeveritySelect')?.value || '';
        let lines = log.defaultValue.split('\n');
        if (get('logFacilitySelect')) {
            const source = get('logFacilitySelect').value;
            const count = parseInt(get('logMaxRows')?.value,10);
            if (count > 0) lines = lines.slice(-count);
            lines = lines.filter(line => {
                const facilityMatches = source === 'any' || line.includes(source + '.');
                const levelMatches = severity === 'any' || line.includes('.' + severity);
                return get('invertLogFacilitySearch').checked !== facilityMatches &&
                    get('invertLogSeveritySearch').checked !== levelMatches;
            });
        } else if (get('logFromTime')) {
            const start = get('logFromTime').value, end = get('logToTime').value;
            const invert = get('invertLogRangeTime').checked;
            // All kernel sample lines in tests/lab/fixtures.py have priority 6.
            const levelMatches = 6 >= Number(severity);
            lines = lines.filter(line => {
                const stamp = /^\[\s*(\d+(?:\.\d+)?)\]/.exec(line);
                const inRange = !!stamp && (!start || +stamp[1] >= +start) && (!end || +stamp[1] <= +end);
                return (!start && !end || invert !== inRange) && get('invertSeverity').checked !== levelMatches;
            });
            if (get('invertAscendingSort').checked) lines.reverse();
        }
        if (text) lines = lines.filter(line => exclude !== line.includes(text));
        log.value = lines.join('\n');
        log.rows = Math.max(1,lines.length);
        log.scrollTop = 0;
    }
    document.addEventListener('input',filter);
    document.addEventListener('change',filter);
    document.addEventListener('click', event => {
        const th = event.target.closest(header);
        if (!th) return;
        const table = th.closest('table');
        const desc = th.dataset.sortDirection === 'asc';
        const column = th.cellIndex;
        const rows = Array.from(table.rows).filter(row => row.cells[column]?.tagName === 'TD' &&
            !row.classList.contains('placeholder'));
        for (const other of th.parentElement.cells) {
            other.removeAttribute('aria-sort');
            other.removeAttribute('data-sort-direction');
        }
        th.dataset.sortDirection = desc ? 'desc' : 'asc';
        th.setAttribute('aria-sort',desc ? 'descending' : 'ascending');
        const value = row => row.cells[column].dataset.value || row.cells[column].textContent.trim();
        rows.sort((a,b) => (desc ? -1 : 1) * collator.compare(value(a),value(b)));
        for (const row of rows) row.parentElement.append(row);
    });
    document.addEventListener('keydown', event => {
        if (!event.isComposing && event.target.matches(header) && ['Enter',' '].includes(event.key)) {
            event.preventDefault();
            event.target.click();
        }
    });
})();
