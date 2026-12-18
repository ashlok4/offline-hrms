# HRMS Design System (Apple-style)

All styling lives in `client/src/core/styles.css`. **No inline styles, no remote fonts.** Use the classes below.
Dark mode is automatic (`prefers-color-scheme`); never hard-code colors — use the variables.
Bare `<button>`, `<input>`, `<select>`, `<textarea>`, `<table>`, `<label>` are already styled, but prefer the classes.

## Tokens (CSS variables)
- Color: `--bg --surface --surface-2 --fg --muted --line --line-strong --accent --accent-soft --ring`; status: `--green --red --orange --blue --gray` (+ `-soft` tints).
- Spacing: `--s-1..--s-12` (4,8,12,16,20,24,32,40,48px). Radii: `--r-sm 8 / --r-md 12 / --r-lg 16 / --r-pill`.
- Type: `--fs-caption 12, --fs-footnote 13, --fs-body 15, --fs-callout 16, --fs-title3 20, --fs-title2 24, --fs-title1 30, --fs-large 36`; font `--font`, `--font-mono`.
- Shadows: `--shadow-sm/md/lg`. Motion: `--t-fast 150ms`, `--t-med 220ms`, `--ease`.
- For SVG charts use `stroke/fill: var(--accent)`, `var(--green)`, `var(--muted)`, `var(--line)` etc. so they theme correctly.

## Page structure
```jsx
<div className="page-header">
  <div><h1 className="page-title">Employees</h1><p className="page-subtitle">Everyone in the company</p></div>
  <div className="page-actions"><button className="btn btn-primary"><Icon name="plus" size={16} />Add employee</button></div>
</div>
<h2 className="section-title">Section</h2>
```

## Cards & grids
```jsx
<div className="card"><div className="card-header"><h2>Title</h2><button className="btn btn-ghost btn-sm">Action</button></div>…</div>
<div className="card card-flush">  {/* no padding: put a .table-wrap/table directly inside */}
<div className="grid grid-4">      {/* .grid = auto-fit; .grid-2/-3/-4 fixed columns, collapse on small screens */}
  <div className="stat-tile"><span className="stat-label">Headcount</span><span className="stat-value">128</span><span className="stat-delta up">+4 this month</span></div>
</div>
<div className="chart-card"><div className="card-header"><h2>Payroll by month</h2></div><svg …/></div>
```
`.stat-delta` takes `.up` (green) / `.down` (red).

## Buttons
`.btn` + one of `.btn-primary` `.btn-secondary` `.btn-ghost` `.btn-danger`; sizes `.btn-sm` `.btn-lg`, `.btn-block`, `.btn-icon` (square icon-only; add `aria-label`).
`<button className="btn btn-danger btn-sm"><Icon name="trash" size={14} />Delete</button>`

## Forms
```jsx
<form>
  <div className="form-grid">                       {/* responsive columns */}
    <div className="field">
      <label className="field-label" htmlFor="n">Name</label>
      <input id="n" className="input" aria-invalid={!!err} />
      {err && <span className="field-error">{err}</span>}   {/* also .field-hint */}
    </div>
    <div className="field"><label className="field-label" htmlFor="d">Dept</label><select id="d" className="select">…</select></div>
    <div className="field span-full"><label className="field-label" htmlFor="x">Notes</label><textarea id="x" className="textarea" /></div>
  </div>
  <div className="form-actions"><button className="btn btn-secondary">Cancel</button><button type="submit" className="btn btn-primary">Save</button></div>
</form>
```
Checkbox: `<label className="check"><input type="checkbox" /> Unread only</label>`.

## Toolbar, segmented control, tabs
```jsx
<div className="toolbar">
  <div className="search"><Icon name="search" size={16} /><input className="input" placeholder="Search" /></div>
  <select className="select">…</select>
  <span className="toolbar-spacer" />
  <div className="segmented" role="tablist"><button className="active" aria-selected="true">Month</button><button>Year</button></div>
</div>
```
`.segmented` and `.tabs` are identical: mark the selected button with `className="active"` (or `aria-selected="true"` / `aria-pressed="true"`).

## Tables
```jsx
<div className="table-wrap"><table className="table">
  <thead><tr><th>Name</th><th className="num">Salary</th><th></th></tr></thead>
  <tbody><tr><td>Ada</td><td className="num">$5,000</td><td><div className="row-actions"><button className="btn btn-ghost btn-sm">Edit</button></div></td></tr></tbody>
</table></div>
```
Sticky header, row hover, `.num` right-aligns with tabular figures, `.table-compact` for dense tables.

## Badges, avatar
`<span className="badge badge-green">Approved</span>` — `badge-green | badge-red | badge-orange | badge-blue | badge-gray`.
Convention: Approved/Active/Paid → green; Rejected/Terminated/Failed → red; Pending/Draft → orange; Info/Processed → blue; Cancelled/Inactive → gray.
`<span className="avatar avatar-lg">AB</span>` (sizes `avatar-sm | (40) | avatar-lg | avatar-xl`); put an `<img>`/`<AuthedImage>` inside for photos.

## Feedback
- Empty/loading/error: core components `<EmptyState title message action icon="…"/>`, `<Loading/>`, `<ErrorState error onRetry/>`, `<Pagination meta onPage/>` (props unchanged; `icon` is new/optional).
- Alerts: `<div className="alert alert-error|alert-success|alert-warning" role="alert"><Icon name="alert"/><div className="alert-body">Message</div></div>` (no modifier = info).
- Toast: `<div className="toast-region"><div className="toast toast-success">Saved</div></div>`.
- Skeleton: `<span className="skeleton skeleton-line" />`.

## Dialog / modal
```jsx
<div className="modal-backdrop"><div className="dialog" role="dialog" aria-modal="true" aria-labelledby="t">
  <h2 className="dialog-title" id="t">Reject request?</h2><p className="muted">This cannot be undone.</p>
  <div className="dialog-actions"><button className="btn btn-secondary">Cancel</button><button className="btn btn-danger">Reject</button></div>
</div></div>
```
Native `<dialog className="dialog">` also works.

## Utilities
`.stack` (vertical, 16px gap; `.stack-sm`, `.stack-lg`), `.row` (horizontal, wraps; `.row-sm`, `.row-between`), `.grow`, `.muted`, `.text-right`, `.text-center`, `.mono`, `.hidden`, `.sr-only`, spacing `.mt-2/4/6`, `.mb-2/4/6`, `.section-title`.

## Print
`@media print` hides sidebar/topbar/toolbar/`button`/`.page-actions`/`.pagination`/`.no-print`, removes shadows, forces black-on-white. Wrap a payslip in `.card` (it avoids page breaks inside) and add `.no-print` to anything screen-only.

## Icons
`import { Icon } from '../core/index.js'` → `<Icon name="users" size={18} />` (inherits `currentColor`; decorative unless `title` is passed; unknown names render a dot).
Names: `home users user building badge briefcase calendar clock check check-circle inbox bell wallet receipt chart settings search plus minus edit trash print download logout chevron chevron-down menu x filter file alert info dot`.

Nav items in a module's `nav` array may carry `icon: 'users'` (any name above), e.g. `{ label: 'Employees', to: '/employees', icon: 'users', roles: [...] }`. Without `icon`, a dot is shown. Core adds the "Notices" item itself.

## Responsive
Sidebar collapses behind a menu button at ≤900px; grids collapse at 1100/700px. Don't set fixed widths; use `.grid`, `.form-grid`, `.table-wrap` (scrolls horizontally).
