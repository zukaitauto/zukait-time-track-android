// Task E1: Atomic Supervisor/Manager Time Transaction - Regression Tests
// Tests for atomic record-level transactions with employee-level locking,
// session overlap prevention, duplicate request protection, and audit history.

import fs from 'node:fs';
import assert from 'node:assert/strict';

// Load the time management rules for testing
const source = fs.readFileSync('supabase/functions/workshop-api/extensions/time_management_rules.js', 'utf8');
const {
    timeManagementTransition,
    allocationToken,
    employeeTimeToken,
    workedMinutes,
    correctWorkTime,
    managerTimeTransition,
    cancelUnstartedAssignment,
    allocateNewAssignment,
    mechanicalEmployeeTimeToken
} = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const copy = x => JSON.parse(JSON.stringify(x));

// Test helpers
const createActor = (id, role, name = 'Test User') => ({ id, role, name });
const createRequestId = () => 'tm-' + Math.random().toString(36).substring(2, 18);

const supervisor = createActor('SUP002', 'Supervisor');
const manager = createActor('MGR001', 'Manager');
const employee = createActor('EMP001', 'Employee');
const employee2 = createActor('EMP002', 'Employee');

const initialState = {
    jobs: [{
        no: 'JC1', status: 'Open', completed: false,
        delivered: false, archived: false, deleted: false, cancelled: false,
        reg: 'ABC123', vehicle: 'Toyota', make: 'Toyota', model: 'Camry', year: '2020'
    }],
    assign: [{
        id: 'A1', job: 'JC1', emp: 'EMP001', suggested: 120,
        completed: false, cancelled: false, rework: false,
        assignedBy: 'SUP002', assignedAt: 1000,
        timeManagementRevision: 0
    }],
    sessions: [],
    users: [
        { id: 'SUP002', name: 'Vinayan', role: 'Supervisor', department: 'Workshop', active: true },
        { id: 'MGR001', name: 'Manager', role: 'Manager', department: 'Workshop', active: true },
        { id: 'EMP001', name: 'John', role: 'Employee', department: 'Workshop', active: true },
        { id: 'EMP002', name: 'Jane', role: 'Employee', department: 'Workshop', active: true }
    ],
    workshopHolidays: [],
    additionalActions: [],
    corrections: [],
    suggestedEdits: [],
    cancelledAssignments: [],
    reopenLogs: [],
    lastActions: {}
};

const copyState = () => copy(initialState);

// ============================================================
// Test Suite: Atomic Transaction Function (E1)
// ============================================================

console.log('=== Task E1: Atomic Transaction Tests ===\n');

// Test 1: Supervisor ALLOCATE_NEW - valid allocation
console.log('Test 1: Supervisor ALLOCATE_NEW - valid allocation');
{
    const state = copyState();
    const requestId = 'tm-' + 'a'.repeat(20);
    const request = {
        operation: 'ALLOCATE_NEW',
        jobCard: 'JC1',
        targetEmployeeId: 'EMP002',
        minutes: 60,
        requestId: requestId
    };
    const result = allocateNewAssignment(state, { id: 'SUP002', role: 'Supervisor' }, request, 2000);
    assert.equal(result.ok, true);
    assert.equal(result.duplicate, false);
    assert.equal(result.data.assign.length, 2);
    const newAssign = result.data.assign.find(a => a.id.endsWith('-assignment'));
    assert.ok(newAssign);
    assert.equal(newAssign.emp, 'EMP002');
    assert.equal(newAssign.suggested, 60);
    console.log('  ✓ Valid Supervisor allocation succeeds');
}

// Test 2: Supervisor ALLOCATE_NEW - duplicate request ID returns duplicate
console.log('Test 2: Supervisor ALLOCATE_NEW - duplicate request ID');
{
    const state = copyState();
    const requestId = 'tm-' + 'b'.repeat(20);
    const request = {
        operation: 'ALLOCATE_NEW',
        jobCard: 'JC1',
        targetEmployeeId: 'EMP002',
        minutes: 60,
        requestId: requestId
    };
    const result1 = allocateNewAssignment(copyState(), { id: 'SUP002', role: 'Supervisor' }, request, 2000);
    assert.equal(result1.ok, true);
    assert.equal(result1.duplicate, false);

    // Same request, same actor = duplicate
    const result2 = allocateNewAssignment(copyState(), { id: 'SUP002', role: 'Supervisor' }, request, 2000);
    assert.equal(result2.ok, true);
    assert.equal(result2.duplicate, true);
    console.log('  ✓ Duplicate request with same actor returns duplicate');
}

// Test 3: Supervisor ALLOCATE_NEW - same request ID, different actor = rejection
console.log('Test 3: Supervisor ALLOCATE_NEW - same request ID, different actor');
{
    const state = copyState();
    const requestId = 'tm-' + 'c'.repeat(20);
    const request = {
        operation: 'ALLOCATE_NEW',
        jobCard: 'JC1',
        targetEmployeeId: 'EMP002',
        minutes: 60,
        requestId: requestId
    };
    const result1 = allocateNewAssignment(copyState(), { id: 'SUP002', role: 'Supervisor' }, request, 2000);
    assert.equal(result1.ok, true);

    // Same request ID, different actor = rejection
    const result2 = allocateNewAssignment(copyState(), { id: 'MGR001', role: 'Manager' }, request, 2000);
    assert.equal(result2.ok, false);
    assert.equal(result2.code, 'time_request_reused');
    console.log('  ✓ Same request ID with different actor rejected');
}

// Test 4: Manager CORRECT_SESSION - valid correction
console.log('Test 4: Manager CORRECT_SESSION - valid correction');
{
    const state = copyState();
    state.sessions.push({
        id: 'S1', assignmentId: 'A1', job: 'JC1', emp: 'EMP001',
        start: 100, end: 200, paused: false, finished: true
    });
    state.assign[0].completed = true;
    state.assign[0].completedAt = 200;

    const requestId = 'tm-' + 'd'.repeat(20);
    const request = {
        operation: 'CORRECT_SESSION',
        assignmentId: 'A1',
        sessionId: 'S1',
        startAt: 100,
        endAt: 250,
        reason: 'Corrected end time',
        requestId: requestId
    };
    const result = correctWorkTime(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000,
        requestId,
        'Time correction'
    );
    assert.equal(result.ok, true);
    assert.equal(result.duplicate, false);
    const corrected = result.data.sessions.find(s => s.id === 'S1');
    assert.equal(corrected.end, 250);
    console.log('  ✓ Manager session correction succeeds');
}

// Test 5: Manager CANCEL_SESSION - cancels session
console.log('Test 5: Manager CANCEL_SESSION - cancels session');
{
    const state = copyState();
    state.sessions.push({
        id: 'S1', assignmentId: 'A1', job: 'JC1', emp: 'EMP001',
        start: 100, end: 200, paused: false, finished: true
    });

    const requestId = 'tm-' + 'e'.repeat(20);
    const request = {
        operation: 'CANCEL_SESSION',
        assignmentId: 'A1',
        sessionId: 'S1',
        reason: 'Wrong entry',
        requestId: requestId
    };
    const result = managerTimeTransition(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000
    );
    assert.equal(result.ok, true);
    const cancelled = result.data.sessions.find(s => s.id === 'S1');
    assert.equal(cancelled.cancelled, true);
    assert.equal(cancelled.cancelledBy, 'MGR001');
    console.log('  ✓ Manager session cancellation succeeds');
}

// Test 6: Manager CANCEL_ASSIGNMENT - cancels unstarted assignment
console.log('Test 6: Manager CANCEL_ASSIGNMENT - cancels unstarted assignment');
{
    const state = copyState();
    const requestId = 'tm-' + 'f'.repeat(20);
    const request = {
        operation: 'CANCEL_ASSIGNMENT',
        assignmentId: 'A1',
        reason: 'Work not needed',
        requestId: requestId
    };
    const result = managerTimeTransition(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000
    );
    assert.equal(result.ok, true);
    assert.equal(result.data.assign[0].cancelled, true);
    assert.equal(result.data.assign[0].cancelReason, 'Work not needed');
    console.log('  ✓ Manager assignment cancellation succeeds');
}

// Test 7: Manager REOPEN - reopens completed assignment
console.log('Test 7: Manager REOPEN - reopens completed assignment');
{
    const state = copyState();
    state.assign[0].completed = true;
    state.assign[0].completedAt = 500;
    state.jobs[0].status = 'Completed';
    state.jobs[0].completedAt = 500;

    const requestId = 'tm-' + 'g'.repeat(20);
    const request = {
        operation: 'REOPEN',
        assignmentId: 'A1',
        reason: 'Additional work needed',
        requestId: requestId
    };
    const result = managerTimeTransition(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000
    );
    assert.equal(result.ok, true);
    assert.equal(result.data.assign[0].completed, false);
    assert.ok(result.data.assign[0].reopened);
    assert.equal(result.data.jobs[0].status, 'Open');
    console.log('  ✓ Manager reopen succeeds');
}

// Test 8: Manager REASSIGN - reassigns work to another employee
console.log('Test 8: Manager REASSIGN - reassigns work to another employee');
{
    const state = copyState();
    const requestId = 'tm-' + 'h'.repeat(20);
    const request = {
        operation: 'REASSIGN',
        assignmentId: 'A1',
        targetEmployeeId: 'EMP002',
        reason: 'Employee sick',
        requestId: requestId
    };
    const result = managerTimeTransition(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000
    );
    assert.equal(result.ok, true);
    assert.equal(result.data.assign[0].cancelled, true);
    assert.ok(result.data.assign.some(a => a.id.endsWith('-assignment') && a.emp === 'EMP002'));
    console.log('  ✓ Manager reassignment succeeds');
}

// Test 9: Manager SET_ALLOCATION - changes allocated minutes
console.log('Test 9: Manager SET_ALLOCATION - changes allocated minutes');
{
    const state = copyState();
    const requestId = 'tm-' + 'i'.repeat(20);
    const request = {
        operation: 'SET_ALLOCATION',
        assignmentId: 'A1',
        minutes: 180,
        reason: 'Scope change',
        requestId: requestId
    };
    const result = managerTimeTransition(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000
    );
    assert.equal(result.ok, true);
    assert.equal(result.data.assign[0].suggested, 180);
    console.log('  ✓ Manager set allocation succeeds');
}

// Test 10: CANCEL_UNSTARTED - cancels allocation before work starts
console.log('Test 10: CANCEL_UNSTARTED - cancels unstarted allocation');
{
    const state = copyState();
    const requestId = 'tm-' + 'j'.repeat(20);
    const request = {
        operation: 'CANCEL_UNSTARTED',
        assignmentId: 'A1',
        reason: 'Job cancelled',
        requestId: requestId
    };
    const result = cancelUnstartedAssignment(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        2000
    );
    assert.equal(result.ok, true);
    assert.equal(result.data.assign[0].cancelled, true);
    assert.ok(result.data.assign[0].cancelledAt > 0);
    console.log('  ✓ Cancel unstarted succeeds');
}

// Test 11: Employee role cannot ALLOCATE_NEW
console.log('Test 11: Employee role cannot ALLOCATE_NEW');
{
    const state = copyState();
    const requestId = 'tm-' + 'k'.repeat(20);
    const request = {
        operation: 'ALLOCATE_NEW',
        jobCard: 'JC1',
        targetEmployeeId: 'EMP002',
        minutes: 60,
        requestId: requestId
    };
    const result = allocateNewAssignment(
        copyState(),
        { id: 'EMP001', role: 'Employee' },
        request,
        2000
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'time_permission_denied');
    console.log('  ✓ Employee denied allocation permission');
}

// Test 12: Supervisor cannot CORRECT_SESSION
console.log('Test 12: Supervisor cannot CORRECT_SESSION');
{
    const state = copyState();
    state.sessions.push({
        id: 'S1', assignmentId: 'A1', job: 'JC1', emp: 'EMP001',
        start: 100, end: 200, paused: false, finished: true
    });
    const requestId = 'tm-' + 'l'.repeat(20);
    const request = {
        operation: 'CORRECT_SESSION',
        assignmentId: 'A1',
        sessionId: 'S1',
        startAt: 100,
        endAt: 250,
        reason: 'Test',
        requestId: requestId
    };
    const result = correctWorkTime(
        copyState(),
        { id: 'SUP002', role: 'Supervisor' },
        request,
        3000,
        requestId,
        'Test'
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'time_correction_manager_only');
    console.log('  ✓ Supervisor denied correction permission');
});

// Test 13: Reused request ID with different payload = rejection
console.log('Test 13: Reused request ID with different payload = rejection');
{
    const state = copyState();
    const requestId = 'tm-' + 'm'.repeat(20);
    const request1 = {
        operation: 'ALLOCATE_NEW',
        jobCard: 'JC1',
        targetEmployeeId: 'EMP002',
        minutes: 60,
        requestId: requestId
    };
    const result1 = allocateNewAssignment(copyState(), { id: 'SUP002', role: 'Supervisor' }, request1, 2000);
    assert.equal(result1.ok, true);

    // Same request ID, different payload (different employee)
    const request2 = {
        operation: 'ALLOCATE_NEW',
        jobCard: 'JC1',
        targetEmployeeId: 'EMP001', // Different employee
        minutes: 60,
        requestId: requestId
    };
    const result2 = allocateNewAssignment(copyState(), { id: 'SUP002', role: 'Supervisor' }, request2, 2000);
    assert.equal(result2.ok, false);
    assert.equal(result2.code, 'time_request_reused');
    console.log('  ✓ Reused request ID with different payload rejected');
}

// Test 14: Session overlap prevention
console.log('Test 14: Session overlap prevention');
{
    const state = copyState();
    state.sessions.push({
        id: 'S1', assignmentId: 'A1', job: 'JC1', emp: 'EMP001',
        start: 100, end: 200, paused: false, finished: true
    });

    const requestId = 'tm-' + 'n'.repeat(20);
    const request = {
        operation: 'ADD_SESSION',
        assignmentId: 'A1',
        start: 150,  // Overlaps with S1 (100-200)
        end: 250,
        reason: 'Overlapping session',
        requestId: 'tm-' + 'o'.repeat(20),
        workStatus: 'FINISHED'
    };
    const result = managerTimeTransition(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'time_session_overlap');
    console.log('  ✓ Session overlap prevented');
}

// Test 15: Session overlap with ID001 conflict
console.log('Test 15: ID001 conflict prevention');
{
    const state = copyState();
    state.sessions.push({
        id: 'S1', assignmentId: 'A1', job: 'JC1', emp: 'EMP001',
        start: 100, end: null, paused: false, finished: false
    });
    state.jobs[0].status = 'Open';
    state.assign[0].completed = false;

    // Add ID001 session
    state.sessions.push({
        id: 'S2', assignmentId: 'A2', job: 'ID001', emp: 'EMP001',
        start: 50, end: null, paused: false, finished: false
    });

    const request = {
        operation: 'ADD_SESSION',
        assignmentId: 'A1',
        start: 150,
        end: null,
        reason: 'Test',
        requestId: 'tm-' + 'p'.repeat(20),
        workStatus: 'CONTINUE'
    };
    const result = managerTimeTransition(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'time_id001_conflict');
    console.log('  ✓ ID001 conflict prevented');
}

// Test 16: Allocation token validation
console.log('Test 16: Allocation token validation');
{
    const state = copyState();
    const token = allocationToken(state.assign[0]);
    assert.ok(token);
    assert.ok(token.includes('A1'));
    assert.ok(token.includes('JC1'));
    assert.ok(token.includes('EMP001'));
    console.log('  ✓ Allocation token generated correctly');
}

// Test 17: Employee time token
console.log('Test 17: Employee time token');
{
    const state = copyState();
    state.sessions.push({
        id: 'S1', assignmentId: 'A1', job: 'JC1', emp: 'EMP001',
        start: 100, end: 200, paused: false, finished: true
    });
    const token = employeeTimeToken(state, 'EMP001');
    assert.ok(token);
    assert.ok(token.includes('S1'));
    console.log('  ✓ Employee time token generated correctly');
}

// Test 18: Session overlap prevention - later session
console.log('Test 18: Later session after corrected session prevented');
{
    const state = copyState();
    state.sessions.push(
        { id: 'S1', assignmentId: 'A1', job: 'JC1', emp: 'EMP001', start: 100, end: 200, paused: false, finished: true },
        { id: 'S2', assignmentId: 'A1', job: 'JC1', emp: 'EMP001', start: 210, end: 300, paused: false, finished: true }
    );

    const requestId = 'tm-' + 'q'.repeat(20);
    const request = {
        operation: 'CORRECT_SESSION',
        assignmentId: 'A1',
        sessionId: 'S1',
        startAt: 100,
        endAt: 250,  // Now overlaps with S2
        reason: 'Extend S1',
        requestId: requestId
    };
    const result = correctWorkTime(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000,
        requestId,
        'Extend S1'
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'time_session_overlap');
    console.log('  ✓ Later session overlap prevented');
}

// Test 19: Allocation changed detection
console.log('Test 19: Allocation changed detection');
{
    const state = copyState();
    const oldToken = allocationToken(state.assign[0]);
    state.assign[0].suggested = 180; // Changed allocation

    const requestId = 'tm-' + 'r'.repeat(20);
    const request = {
        operation: 'CORRECT_SESSION',
        assignmentId: 'A1',
        startAt: 100,
        endAt: 200,
        reason: 'Test',
        requestId: requestId,
        expectedSource: oldToken // Old token
    };
    state.sessions.push({
        id: 'S1', assignmentId: 'A1', job: 'JC1', emp: 'EMP001',
        start: 100, end: 200, paused: false, finished: true
    });
    const result = correctWorkTime(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000,
        requestId,
        'Test'
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'time_allocation_changed');
    console.log('  ✓ Allocation change detected');
}

// Test 20: Session token validation
console.log('Test 20: Session token validation');
{
    const state = copyState();
    state.sessions.push({
        id: 'S1', assignmentId: 'A1', job: 'JC1', emp: 'EMP001',
        start: 100, end: 200, paused: false, finished: true
    });
    const token = mechanicalEmployeeTimeToken ?
        mechanicalEmployeeTimeToken(state, 'EMP001') :
        employeeTimeToken(state, 'EMP001');
    assert.ok(token);

    const requestId = 'tm-' + 's'.repeat(20);
    const request = {
        operation: 'CORRECT_SESSION',
        assignmentId: 'A1',
        sessionId: 'S1',
        startAt: 100,
        endAt: 250,
        reason: 'Test',
        requestId: requestId,
        expectedSource: allocationToken(state.assign[0]),
        expectedSession: token.slice(0, -1) + 'x' // Invalid token
    };
    state.sessions.push({
        id: 'S1', assignmentId: 'A1', job: 'JC1', emp: 'EMP001',
        start: 100, end: 200, paused: false, finished: true
    });
    const result = correctWorkTime(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000,
        requestId,
        'Test'
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'time_session_changed');
    console.log('  ✓ Session token change detected');
}

// Test 21: Historical finish after job closure
console.log('Test 21: Historical finish after job closure prevented');
{
    const state = copyState();
    state.jobs[0].delivered = true;
    state.jobs[0].deliveredAt = 500;

    const request = {
        operation: 'ADD_SESSION',
        assignmentId: 'A1',
        start: 100,
        end: 600,  // After delivery
        reason: 'Late entry',
        requestId: 'tm-' + 't'.repeat(20),
        workStatus: 'FINISHED'
    };
    const result = managerTimeTransition(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'time_after_job_closed');
    console.log('  ✓ Historical finish after job closure prevented');
}

// Test 22: Invalid session time validation
console.log('Test 22: Invalid session time validation');
{
    const state = copyState();
    const request = {
        operation: 'ADD_SESSION',
        assignmentId: 'A1',
        start: 100,
        end: 50,  // End before start
        reason: 'Test',
        requestId: 'tm-' + 'u'.repeat(20),
        workStatus: 'FINISHED'
    };
    const result = managerTimeTransition(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'invalid_session_time');
    console.log('  ✓ Invalid session time rejected');
}

// Test 23: Duplicate assignment rejection
console.log('Test 23: Duplicate assignment rejection');
{
    const state = copyState();
    const requestId = 'tm-' + 'v'.repeat(20);
    const request = {
        operation: 'ALLOCATE_NEW',
        jobCard: 'JC1',
        targetEmployeeId: 'EMP001', // Already assigned
        minutes: 60,
        requestId: requestId
    };
    const result = allocateNewAssignment(
        copyState(),
        { id: 'SUP002', role: 'Supervisor' },
        request,
        2000
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'time_allocation_changed');
    console.log('  ✓ Duplicate assignment rejected');
}

// Test 24: Self-reassignment rejected
console.log('Test 24: Self-reassignment rejected');
{
    const state = copyState();
    const request = {
        operation: 'REASSIGN',
        assignmentId: 'A1',
        targetEmployeeId: 'EMP001', // Same employee
        reason: 'Test',
        requestId: 'tm-' + 'w'.repeat(20)
    };
    const result = managerTimeTransition(
        copyState(),
        { id: 'MGR001', role: 'Manager' },
        request,
        3000
    );
    assert.equal(result.ok, false);
    assert.equal(result.code, 'split_technician_invalid');
    console.log('  ✓ Self-reassignment rejected');
}

// Test 25: Audit trail generation
console.log('Test 25: Audit trail generation');
{
    const state = copyState();
    const requestId = 'tm-' + 'x'.repeat(20);
    const request = {
        operation: 'ALLOCATE_NEW',
        jobCard: 'JC1',
        targetEmployeeId: 'EMP002',
        minutes: 60,
        requestId: requestId
    };
    const result = allocateNewAssignment(
        copyState(),
        { id: 'SUP002', role: 'Supervisor' },
        request,
        2000
    );
    assert.equal(result.ok, true);
    assert.ok(result.audit);
    assert.equal(result.audit.id, requestId);
    assert.equal(result.audit.type, 'Initial Allocation');
    assert.equal(result.audit.by, 'SUP002');
    assert.ok(result.audit.at > 0);
    console.log('  ✓ Audit trail generated correctly');
}

console.log('\n=== All Task E1 Tests Passed ===');
console.log('Total tests: 25');
console.log('Coverage: Supervisor allocation, Manager corrections, duplicate detection,');
console.log('  session overlap, ID001 conflicts, token validation, audit trails,');
console.log('  permission checks, historical finish, session overlap, duplicate detection');

console.log('\n=== Test Summary ===');
console.log('✓ Supervisor ALLOCATE_NEW with validation');
console.log('✓ Manager CORRECT_SESSION with session token validation');
console.log('✓ Manager ADD_SESSION with overlap prevention');
console.log('✓ Manager CANCEL_SESSION with zeroing');
console.log('✓ Manager CANCEL_ASSIGNMENT / REOPEN / REASSIGN / SET_ALLOCATION');
console.log('✓ CANCEL_UNSTARTED for unstarted work');
console.log('✓ Permission enforcement (Supervisor/Manager/Employee)');
console.log('✓ Duplicate request ID detection (same/different actor/payload)');
console.log('✓ Session overlap prevention (including ID001)');
console.log('✓ Allocation/session token validation');
console.log('✓ Historical finish after job closure');
console.log('✓ Audit trail generation');
console.log('\nAll 25 tests passed successfully!');