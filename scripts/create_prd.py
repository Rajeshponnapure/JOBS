from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.section import WD_SECTION
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

OUT = 'Career_Agent_PRD.docx'

NAVY = '173B56'
BLUE = '1B65D8'
PALE_BLUE = 'EAF2FF'
PALE_GRAY = 'F5F7F7'
GRID = 'D9D9D9'
BLACK = RGBColor(0, 0, 0)
GRAY = RGBColor(83, 97, 108)


def set_cell_shading(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn('w:shd'))
    if shd is None:
        shd = OxmlElement('w:shd')
        tc_pr.append(shd)
    shd.set(qn('w:fill'), fill)


def set_cell_border(cell, color=GRID, size='6'):
    tc_pr = cell._tc.get_or_add_tcPr()
    borders = tc_pr.first_child_found_in('w:tcBorders')
    if borders is None:
        borders = OxmlElement('w:tcBorders')
        tc_pr.append(borders)
    for edge in ('top', 'left', 'bottom', 'right'):
        tag = f'w:{edge}'
        element = borders.find(qn(tag))
        if element is None:
            element = OxmlElement(tag)
            borders.append(element)
        element.set(qn('w:val'), 'single')
        element.set(qn('w:sz'), size)
        element.set(qn('w:space'), '0')
        element.set(qn('w:color'), color)


def set_cell_margins(cell, top=90, start=110, bottom=90, end=110):
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in('w:tcMar')
    if tc_mar is None:
        tc_mar = OxmlElement('w:tcMar')
        tc_pr.append(tc_mar)
    for side, value in [('top', top), ('start', start), ('bottom', bottom), ('end', end)]:
        node = tc_mar.find(qn(f'w:{side}'))
        if node is None:
            node = OxmlElement(f'w:{side}')
            tc_mar.append(node)
        node.set(qn('w:w'), str(value))
        node.set(qn('w:type'), 'dxa')


def set_repeat_table_header(row):
    tr_pr = row._tr.get_or_add_trPr()
    tbl_header = OxmlElement('w:tblHeader')
    tbl_header.set(qn('w:val'), 'true')
    tr_pr.append(tbl_header)


def set_column_width(cell, inches):
    cell.width = Inches(inches)
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_w = tc_pr.find(qn('w:tcW'))
    if tc_w is None:
        tc_w = OxmlElement('w:tcW')
        tc_pr.append(tc_w)
    tc_w.set(qn('w:w'), str(int(inches * 1440)))
    tc_w.set(qn('w:type'), 'dxa')


def style_run(run, size=10.5, bold=False, color=BLACK, italic=False):
    run.font.name = 'Aptos'
    run._element.rPr.rFonts.set(qn('w:ascii'), 'Aptos')
    run._element.rPr.rFonts.set(qn('w:hAnsi'), 'Aptos')
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.color.rgb = color


def add_body(doc, text, bold_lead=None):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(7)
    p.paragraph_format.line_spacing = 1.16
    if bold_lead and text.startswith(bold_lead):
        style_run(p.add_run(bold_lead), bold=True)
        style_run(p.add_run(text[len(bold_lead):]))
    else:
        style_run(p.add_run(text))
    return p


def add_bullet(doc, text):
    p = doc.add_paragraph(style='List Bullet')
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.line_spacing = 1.1
    style_run(p.add_run(text), size=10.3)
    return p


def add_heading(doc, text, level=1):
    p = doc.add_paragraph(style=f'Heading {level}')
    p.paragraph_format.space_before = Pt(16 if level == 1 else 10)
    p.paragraph_format.space_after = Pt(6)
    run = p.add_run(text)
    style_run(run, size=16 if level == 1 else 12, bold=True)
    return p


def add_table(doc, headers, rows, widths):
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.style = 'Table Grid'
    header_cells = table.rows[0].cells
    set_repeat_table_header(table.rows[0])
    for idx, header in enumerate(headers):
        cell = header_cells[idx]
        set_cell_shading(cell, NAVY)
        set_cell_border(cell)
        set_cell_margins(cell)
        set_column_width(cell, widths[idx])
        cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
        p = cell.paragraphs[0]
        p.paragraph_format.space_after = Pt(0)
        style_run(p.add_run(header), size=9.5, bold=True, color=RGBColor(255, 255, 255))
    for row_idx, row in enumerate(rows):
        cells = table.add_row().cells
        for idx, value in enumerate(row):
            cell = cells[idx]
            set_cell_shading(cell, 'FFFFFF' if row_idx % 2 == 0 else PALE_GRAY)
            set_cell_border(cell)
            set_cell_margins(cell)
            set_column_width(cell, widths[idx])
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.08
            style_run(p.add_run(str(value)), size=9.2)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)
    return table


def add_status_table(doc):
    add_table(doc,
        ['Area', 'Current MVP', 'Production release requirement'],
        [
            ['Resume intake', 'PDF DOCX TXT and Markdown upload; profile extraction; local duplicate protection', 'Encrypted object storage, malware scanning, immutable version history, evidence spans, deletion workflow'],
            ['Job discovery', 'Public Jobicy, Greenhouse, Lever, and Ashby connectors', 'Licensed India and international sources, source contracts, freshness SLAs, official verification registry'],
            ['Matching', 'Explainable heuristic score and basic country restriction checks', 'Taxonomy, labeled evaluation set, calibrated rule and model versions, fairness review'],
            ['Applications', 'Packet preparation, approval, and official-form handoff', 'Permitted provider integrations, OAuth email, receipt verification, audited execution workers'],
            ['Platform security', 'Single-user local development storage', 'OIDC, MFA, PostgreSQL row-level isolation, KMS, vault, observability, incident response']
        ],
        [1.35, 2.45, 2.70])


def make_doc():
    doc = Document()
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(0.7)
    section.bottom_margin = Inches(0.7)
    section.left_margin = Inches(0.78)
    section.right_margin = Inches(0.78)

    styles = doc.styles
    styles['Normal'].font.name = 'Aptos'
    styles['Normal']._element.rPr.rFonts.set(qn('w:ascii'), 'Aptos')
    styles['Normal']._element.rPr.rFonts.set(qn('w:hAnsi'), 'Aptos')
    styles['Normal'].font.size = Pt(10.5)
    for name in ['Title', 'Heading 1', 'Heading 2']:
        styles[name].font.name = 'Aptos Display' if name == 'Title' else 'Aptos'
        styles[name]._element.rPr.rFonts.set(qn('w:ascii'), styles[name].font.name)
        styles[name]._element.rPr.rFonts.set(qn('w:hAnsi'), styles[name].font.name)
        styles[name].font.color.rgb = BLACK

    # Cover
    doc.add_paragraph().paragraph_format.space_after = Pt(60)
    title = doc.add_paragraph(style='Title')
    title.alignment = WD_ALIGN_PARAGRAPH.LEFT
    title.paragraph_format.space_after = Pt(14)
    style_run(title.add_run('Career Agent Product Requirements Document'), size=28, bold=True)
    subtitle = doc.add_paragraph()
    subtitle.paragraph_format.space_after = Pt(24)
    style_run(subtitle.add_run('Product definition, launch requirements, and delivery plan'), size=14, color=GRAY)
    meta = doc.add_table(rows=4, cols=2)
    meta.alignment = WD_TABLE_ALIGNMENT.LEFT
    entries = [('Product', 'Career Agent'), ('Document version', '1.0'), ('Date', 'September 9 2026'), ('Owner', 'Product and Engineering')]
    for idx, (key, value) in enumerate(entries):
        for col, text in enumerate((key, value)):
            cell = meta.cell(idx, col)
            set_cell_shading(cell, PALE_GRAY if col == 0 else 'FFFFFF')
            set_cell_border(cell)
            set_cell_margins(cell, 120, 140, 120, 140)
            set_column_width(cell, 1.7 if col == 0 else 4.9)
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            style_run(p.add_run(text), size=10.5, bold=(col == 0))
    doc.add_paragraph().paragraph_format.space_after = Pt(110)
    add_body(doc, 'Career Agent helps candidates discover verified jobs, understand fit and eligibility, prepare truthful applications, and retain control over every external action. The product is designed for high-quality applications rather than maximum application volume.')
    doc.add_page_break()

    add_heading(doc, 'Product Summary')
    add_body(doc, 'Career Agent is a consent-led career workflow. A candidate uploads a resume, reviews a structured profile, receives current roles from approved sources, inspects transparent match reasons, selects jobs with checkboxes, prepares an application packet, and approves the exact content before any employer-facing step occurs.')
    add_body(doc, 'The product must never fabricate a job, employer, URL, eligibility outcome, salary, sponsorship claim, resume fact, application answer, or submission status. It must distinguish what is automated from what requires the candidate to act.')

    add_heading(doc, 'Current Delivery Status')
    add_body(doc, 'The repository contains a functioning local MVP. It proves the core workflow, but it is not a production service. Production work remains across identity, secure storage, commercial source integrations, evaluation, and permitted execution channels.')
    add_status_table(doc)

    add_heading(doc, 'Problem Statement')
    add_body(doc, 'Job seekers face fragmented sources, stale listings, unclear eligibility, repetitive forms, and little visibility into why a role fits. Existing automated apply tools frequently optimize for application volume, which risks irrelevant submissions, inaccurate answers, duplicate applications, and policy violations.')
    add_body(doc, 'Career Agent solves the workflow problem by concentrating on verified opportunities, evidence-backed matching, explicit candidate control, and a reliable application history.')

    add_heading(doc, 'Product Goals')
    for item in [
        'Turn a resume into a user-reviewed, structured candidate profile.',
        'Find a focused set of current opportunities from allowed sources.',
        'Rank fit and eligibility transparently while treating unknowns as unknowns.',
        'Prepare truthful application materials and surface missing information.',
        'Require job-specific approval before a submission, email, declaration, or consent action.',
        'Maintain a complete application timeline with provenance and duplicate protections.'
    ]:
        add_bullet(doc, item)

    add_heading(doc, 'Non Goals')
    for item in [
        'Bypass CAPTCHA, MFA, authentication controls, anti-bot systems, or source restrictions.',
        'Scrape or automate prohibited job platforms without an approved integration.',
        'Guarantee interviews, offers, salaries, sponsorship, or hiring outcomes.',
        'Treat remote work as worldwide eligibility without published evidence.',
        'Submit an application or send an email using a blanket or perpetual approval.'
    ]:
        add_bullet(doc, item)

    doc.add_page_break()
    add_heading(doc, 'Users and Jobs To Be Done')
    add_table(doc,
        ['User', 'Primary need', 'Success outcome'],
        [
            ['Fresher or early career candidate', 'Find realistic entry-level work without applying to roles with hidden barriers', 'A manageable shortlist with clear skills, location, and eligibility reasons'],
            ['Experienced professional', 'Track a focused international or remote search across several role families', 'High-fit roles, saved preferences, and a reliable application record'],
            ['Career coach or support operator', 'Help a candidate understand fit without inventing personal information', 'Evidence-linked profile review and auditable preparation workflow'],
            ['Operations and compliance team', 'Operate source integrations and user data safely', 'Source health, rate-limit controls, audit events, and privacy controls']
        ],
        [1.35, 3.10, 2.05])

    add_heading(doc, 'Primary User Journey')
    steps = [
        ('Upload and analyze', 'Candidate uploads a resume. The system scans the file, extracts text, creates a draft profile, and reports parsing uncertainty.'),
        ('Confirm profile', 'Candidate confirms contact details, skills, roles, location, experience, and work authorization. Unconfirmed inferences remain search aids only.'),
        ('Discover and verify', 'Workers retrieve approved source feeds, normalize records, verify freshness, remove explicit test or demo postings, and flag closed jobs.'),
        ('Understand fit', 'The dashboard shows score, band, skills coverage, gaps, location, remote policy, authorization warning, source, and last verification time.'),
        ('Select and prepare', 'The candidate checks roles and generates separate packets. Missing answers block approval rather than being invented.'),
        ('Approve and apply', 'The candidate reviews employer, URL, documents, answers, declarations, and warnings. An expiring approval authorizes only that packet and method.'),
        ('Track outcome', 'The system records handoff, receipt, user-confirmed submission, interview, offer, rejection, withdrawal, or manual action required.')
    ]
    add_table(doc, ['Step', 'Candidate experience'], steps, [1.55, 4.95])

    add_heading(doc, 'Functional Requirements')
    add_table(doc,
        ['Capability', 'Requirement', 'Acceptance signal'],
        [
            ['Resume management', 'Accept PDF, DOCX, TXT, and Markdown. Store a versioned original and preserve source evidence.', 'Duplicate file is recovered or reused without overwriting a confirmed profile.'],
            ['Profile intelligence', 'Extract explicit skills, education, projects, experience, titles, contact methods, and warnings.', 'Each application-safe fact is explicit or user confirmed.'],
            ['Discovery', 'Use approved APIs, feeds, and official pages. Capture source URL, external ID, discovery time, and verification time.', 'No listing appears as open without current source evidence.'],
            ['Filtering', 'Support fresher, experienced, both, remote, hybrid, on-site, India, international, country, skills, score, sponsorship, and employment type.', 'Filters compose predictably and reset to defaults.'],
            ['Matching', 'Score required skills, preferred skills, role, experience, education, technology, location, work authorization, salary, and employment type.', 'Every displayed score has factor reasons, gaps, confidence, and scoring version.'],
            ['Preparation', 'Create role-specific resume/cover letter/answer drafts and identify missing information.', 'No missing value is silently populated.'],
            ['Approval and execution', 'Use job-specific, content-hashed, expiring approval before an irreversible action.', 'Content or method changes invalidate approval.'],
            ['Tracking', 'Record event history and prevent duplicate active applications.', 'Submission state requires receipt or candidate confirmation.']
        ],
        [1.35, 3.65, 1.50])

    doc.add_page_break()
    add_heading(doc, 'Matching and Eligibility Rules')
    add_body(doc, 'Eligibility is evaluated before fit. An explicit hard conflict, such as a country-restricted remote role where the candidate has no confirmed right to work in an allowed country, produces Not Eligible. Missing sponsorship or authorization information remains Unknown or Check Required rather than becoming an assumed rejection or approval.')
    add_table(doc,
        ['Dimension', 'Default treatment', 'Candidate explanation'],
        [
            ['Required skills', 'High weight; gaps reduce fit and are listed', 'Matches X of Y detected requirements'],
            ['Preferred skills', 'Bonus only; absence never creates ineligibility', 'Preferred qualifications missing or matched'],
            ['Experience and seniority', 'Compare explicit months and published level', 'Candidate experience versus listing signal'],
            ['Role and technology', 'Use title taxonomy and confirmed skills', 'Target-role alignment and tool coverage'],
            ['Location and remote policy', 'Evaluate mode, country restriction, and timezone if published', 'Remote worldwide, country restricted, or unclear'],
            ['Authorization and sponsorship', 'Use explicit candidate and employer statements only', 'Eligible, not eligible, check required, or unknown'],
            ['Education and certification', 'Separate required from preferred', 'Evidence-backed qualification coverage']
        ],
        [1.55, 2.70, 2.25])
    add_body(doc, 'Bands are Strong Match, Good Match, Potential Match, Weak Match, and Not Eligible. Score thresholds and weights are versioned by job family. The product must retain the inputs, policy version, and source evidence needed to reproduce a displayed result.')

    add_heading(doc, 'Dashboard Requirements')
    for item in [
        'Overview shows profile health, verified job count, strong-match count, selected jobs, prepared applications, and warnings.',
        'Jobs presents checkbox selection, filters, sorting, current source link, work mode, market, salary when published, score, reasons, and eligibility label.',
        'Profile makes application identity explicit: professional email is used in prepared answers only and is never used to send without approval.',
        'Applications shows packet state, missing fields, approval expiry, handoff instructions, receipt evidence, and outcome timeline.',
        'The interface remains keyboard accessible, screen-reader understandable, color-independent for statuses, and usable on mobile.'
    ]:
        add_bullet(doc, item)

    add_heading(doc, 'Data and Integrations')
    add_table(doc,
        ['Domain', 'Core entities', 'Production policy'],
        [
            ['Candidate', 'User, Resume, Candidate Profile, Skill, Experience, Education, Preference', 'Encrypted PII, user isolation, evidence provenance, export and deletion support'],
            ['Jobs', 'Company, Job, Job Source, Job Requirement, Match', 'Canonical ID, source variants, content hash, status and freshness history'],
            ['Applications', 'Application, Document, Question, Response, Email, Approval, Event', 'Immutable event trail, dedupe key, packet hash, receipt reference'],
            ['Integrations', 'Credential, source connector, OAuth grant, webhook event', 'Vault-only credentials, least-privilege scopes, rotation, source kill switch']
        ],
        [1.20, 3.10, 2.20])

    doc.add_page_break()
    add_heading(doc, 'Security Privacy and Compliance')
    for item in [
        'Use OIDC, MFA for sensitive actions, row-level authorization, encrypted transport, encrypted storage, and scoped short-lived service credentials.',
        'Store provider tokens only in a secret vault. Never expose passwords, refresh tokens, or raw resume text in browser state, logs, analytics, or error messages.',
        'Treat resumes and job descriptions as untrusted input. Schema-validate LLM output and keep deterministic policy rules authoritative.',
        'Respect provider contracts, API terms, robots policies, rate limits, privacy requirements, and applicable employment and data-protection laws.',
        'Do not use browser automation to bypass CAPTCHA, login, MFA, or platform rules. Fall back to an official URL and a concise manual checklist.',
        'Maintain audit events for profile changes, source retrieval, preparation, approvals, execution attempts, receipts, and user-confirmed outcomes.'
    ]:
        add_bullet(doc, item)

    add_heading(doc, 'Non Functional Requirements')
    add_table(doc,
        ['Area', 'Requirement'],
        [
            ['Reliability', 'Idempotent jobs and applications, retries with backoff, dead-letter handling, source circuit breakers, and no blind retry after ambiguous submission.'],
            ['Performance', 'Interactive dashboard actions under two seconds for cached data; background processing for parsing, discovery, and preparation.'],
            ['Freshness', 'Display last-verified time. Re-check selected roles before handoff and mark removed postings unavailable.'],
            ['Observability', 'Metrics for source health, parse errors, match calibration, stale jobs, approval failures, and manual-action rate.'],
            ['Accessibility', 'WCAG-oriented semantic controls, keyboard navigation, visible focus, and screen-reader descriptions for match explanations.'],
            ['Data retention', 'Configurable retention, deletion/export workflow, minimal logging, tested backups, and restoration procedures.']
        ],
        [1.35, 5.15])

    add_heading(doc, 'Success Metrics')
    add_table(doc,
        ['Metric', 'Definition', 'Launch guardrail'],
        [
            ['Verified-open rate', 'Share of displayed listings still live at refresh or handoff', 'No role is represented as open after a source confirms removal'],
            ['Match usefulness', 'Candidate save or prepare rate by score band', 'Strong and Good bands outperform lower bands'],
            ['Profile quality', 'Correction rate and unresolved-critical-field rate', 'Critical application fields require confirmation'],
            ['Safety', 'Unapproved external actions and duplicate applications', 'Zero unapproved actions; duplicate block always active'],
            ['Completion', 'Prepared packet to user-confirmed application conversion', 'Improve without lowering eligibility or truthfulness controls']
        ],
        [1.45, 3.45, 1.70])

    add_heading(doc, 'Dependencies and Risks')
    add_table(doc,
        ['Risk or dependency', 'Mitigation'],
        [
            ['India market coverage needs permitted provider access', 'Select and contract licensed API partners or register official employer feeds; do not scrape prohibited platforms.'],
            ['Job pages change or close', 'Run source contracts, freshness verification, closure detection, and official link rechecks.'],
            ['Ambiguous applicant data', 'Require profile review and block missing required answers.'],
            ['LLM extraction error', 'Use schema validation, evidence spans, deterministic validators, evaluation datasets, and user confirmation.'],
            ['Submission ambiguity', 'Use receipts, idempotency keys, and manual confirmation; never auto-resubmit blindly.']
        ],
        [2.25, 4.35])

    doc.add_page_break()
    add_heading(doc, 'Delivery Plan')
    add_table(doc,
        ['Phase', 'Outcome', 'Release gate'],
        [
            ['Zero MVP stabilization', 'Tests, source health, evidence-aware profile review, local persistence hardening', 'Critical workflow tests pass and duplicate or unsafe actions are blocked'],
            ['One production foundation', 'Identity, encrypted storage, PostgreSQL, workflow engine, vault, audit and observability', 'Security, privacy, backup, and operational reviews complete'],
            ['Two discovery expansion', 'Licensed India and international sources, official source registry, freshness and dedupe pipeline', 'Every listing has provenance and current status'],
            ['Three match quality', 'Taxonomy, evaluation set, calibrated scoring, fairness and quality checks', 'Agreed relevance and false-exclusion thresholds achieved'],
            ['Four execution integrations', 'Permitted application and email channels, packet signing, receipt capture', 'No external action occurs without exact approval'],
            ['Five controlled launch', 'Pilot cohort, feature flags, incident response, support procedures', 'Pilot meets safety, quality, and operations targets']
        ],
        [1.40, 3.55, 1.65])

    add_heading(doc, 'Launch Acceptance Criteria')
    for item in [
        'A candidate can upload one resume, retain a versioned copy, and confirm all application-safe profile information.',
        'Each job shown has source, URL, last verification time, normalized fields, match reasons, and an explicit eligibility state.',
        'Required and preferred qualifications remain distinct in matching and in the user explanation.',
        'Selection does not submit. Any change to content, job, method, or declaration invalidates the corresponding approval.',
        'The system routes CAPTCHA, login, unsupported fields, and platform restrictions to an official manual action path.',
        'Applications have an auditable timeline and no active duplicate can be prepared without a deliberate user override.',
        'Security, privacy, legal, accessibility, and source-compliance reviews have passed for each enabled integration.'
    ]:
        add_bullet(doc, item)

    add_heading(doc, 'Decision')
    add_body(doc, 'Proceed with the staged plan. The present MVP should be used for local validation and controlled pilots only. Production release should begin after the foundation and discovery phases are complete, not after adding more browser automation.')

    doc.save(OUT)


if __name__ == '__main__':
    make_doc()
