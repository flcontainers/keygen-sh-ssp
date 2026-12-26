document.addEventListener('DOMContentLoaded', function() {
    // Check and clean URL parameters
    cleanURLParameters();
});

function cleanURLParameters() {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.has('iss')) {
        console.log('Detected iss parameter:', urlParams.get('iss'));
        // Remove the iss parameter
        urlParams.delete('iss');
        // Update URL without reloading the page
        const newURL = window.location.pathname + (urlParams.toString() ? '?' + urlParams.toString() : '');
        window.history.replaceState({}, '', newURL);
    }
}

document.addEventListener('DOMContentLoaded', function() {
    loadLicenses();

    // Close modal when clicking the X or outside the modal
    document.querySelector('.close-modal')?.addEventListener('click', closeModal);
    window.addEventListener('click', (event) => {
        const modal = document.getElementById('createLicenseModal');
        if (event.target === modal) {
            closeModal();
        }
    });

    document.getElementById('createLicenseForm')?.addEventListener('submit', createLicense);
    document.getElementById('createUserForm')?.addEventListener('submit', validateUserForm);
    document.getElementById('extendPolicyForm')?.addEventListener('submit', extendPolicyLicenses);
    document.getElementById('deactivatePolicyForm')?.addEventListener('submit', deactivatePolicyMachines);
    // Open the calendar on a click anywhere in the field, not just on the small icon.
    document.getElementById('extendExpiryDate')?.addEventListener('click', event => {
        try { event.target.showPicker?.(); } catch (_) { /* unsupported: icon still works */ }
    });
    document.getElementById('license-search')?.addEventListener('keyup', filterLicenses);
    document.getElementById('status-filter')?.addEventListener('change', filterLicenses);
});

// The full list is fetched once (fast - served from the server-side cache) and kept
// here; rendering to the DOM is what's lazy, so search still runs over the whole dataset.
let allLicenses = [];
let visibleLicenses = [];
let renderedCount = 0;
const LICENSE_RENDER_BATCH_SIZE = 50;

let licenseLoadObserver = null;

function getLicenseLoadObserver() {
    if (licenseLoadObserver) return licenseLoadObserver;

    const sentinel = document.getElementById('licenses-load-sentinel');
    // .table-container scrolls internally (max-height + overflow-y), it's not the
    // window - the observer's root has to be that container, not the viewport default.
    licenseLoadObserver = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting) {
            renderNextLicenseBatch();
        }
    }, {
        root: document.querySelector('.table-container'),
        // Fire while the sentinel is still ~400px below the visible area, so the next
        // batch is already in the DOM by the time the user actually scrolls to it -
        // otherwise the content height (and scrollbar thumb) jumps right at the boundary
        // the user is looking at, which reads as the scrollbar stuttering/animating.
        rootMargin: '400px 0px'
    });
    licenseLoadObserver.observe(sentinel);
    return licenseLoadObserver;
}

function buildLicenseRow(license) {
    const row = document.createElement('tr');
    const status = license.status || 'UNKNOWN';
    const statusLower = status.toLowerCase();
    const statusClass = statusLower === 'active' ? 'active' : statusLower === 'inactive' ? 'inactive' : 'other';
    row.innerHTML = `
        <td data-label="Name"><code>${escapeHtml(license.name)}</code></td>
        <td data-label="Key"><code>${escapeHtml(license.key)}</code></td>
        <td data-label="Status"><span class="status-badge ${statusClass}">${escapeHtml(status)}</span></td>
        <td>
            <button class="btn btn-primary" data-action="view-license" data-id="${escapeHtml(license.id)}">View</button>
            <button class="btn btn-warning" data-action="renew-license" data-id="${escapeHtml(license.id)}">Renew</button>
            <button class="btn btn-danger" data-action="delete-license" data-id="${escapeHtml(license.id)}">Delete</button>
        </td>
    `;
    return row;
}

function renderNextLicenseBatch() {
    const licensesTableBody = document.querySelector('#licenses-table tbody');
    const nextBatch = visibleLicenses.slice(renderedCount, renderedCount + LICENSE_RENDER_BATCH_SIZE);

    const fragment = document.createDocumentFragment();
    nextBatch.forEach(license => fragment.appendChild(buildLicenseRow(license)));
    licensesTableBody.appendChild(fragment);

    renderedCount += nextBatch.length;

    const sentinel = document.getElementById('licenses-load-sentinel');
    sentinel.style.display = renderedCount < visibleLicenses.length ? '' : 'none';
}

// Resets the table and (re)starts incremental rendering from `visibleLicenses`.
// Called on initial load and whenever the search filter changes.
function renderLicensesFromScratch() {
    const licensesTableBody = document.querySelector('#licenses-table tbody');
    licensesTableBody.innerHTML = '';
    renderedCount = 0;

    if (visibleLicenses.length === 0) {
        licensesTableBody.innerHTML = '<tr><td colspan="4">No licenses found.</td></tr>';
        document.getElementById('licenses-load-sentinel').style.display = 'none';
        return;
    }

    renderNextLicenseBatch();
    getLicenseLoadObserver(); // no-op if already observing
}

async function loadLicenses() {
    try {
        const response = await fetch('/api/admin/licenses', {
            method: 'GET',
            headers: {
                'Accept': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error('Failed to fetch licenses');
        }

        const data = await response.json();
        allLicenses = data.licenses;

        populateStatusFilter();

        // Re-apply whatever search term/status filter is currently selected
        filterLicenses();
    } catch (error) {
        console.error('Error loading licenses:', error);
        alert('Failed to load licenses. Please try again later.');
    }
}

// Rebuilds the dropdown from whatever statuses are actually present in allLicenses,
// so it only ever offers states that are really detected - not a hardcoded guess at
// Keygen's status enum. Preserves the current selection across refreshes when possible.
//
// Counts are derived from allLicenses, which is only ever as fresh as the last
// loadLicenses() call - itself served from the server's 5-minute license cache. A
// license whose status changes purely because time passed (e.g. ACTIVE -> EXPIRED)
// won't be reflected here until that cache entry expires or is explicitly patched
// (as create/delete/renew already do server-side). Same staleness window as the
// per-row status badges already have, just more visible as a wrong count.
function populateStatusFilter() {
    const statusSelect = document.getElementById('status-filter');
    const previousValue = statusSelect.value || 'all';

    const countsByStatus = new Map();
    allLicenses.forEach(license => {
        if (!license.status) return;
        countsByStatus.set(license.status, (countsByStatus.get(license.status) || 0) + 1);
    });

    const statuses = [...countsByStatus.keys()].sort();

    statusSelect.innerHTML = [`<option value="all">All Statuses (${allLicenses.length})</option>`]
        .concat(statuses.map(status =>
            `<option value="${status.toLowerCase()}">${escapeHtml(status)} (${countsByStatus.get(status)})</option>`
        ))
        .join('');

    statusSelect.value = statuses.some(status => status.toLowerCase() === previousValue) ? previousValue : 'all';
}

async function viewLicenseDetails(licenseId) {
    try {
        // Machines don't depend on the details response, so request both at once.
        // fetchMachines handles its own errors, so this promise never rejects.
        const machinesLoaded = fetchMachines(licenseId);

        const response = await fetch(`/api/licenses/${licenseId}`, {
            method: 'GET',
            headers: {
                'Accept': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error('Failed to fetch license details');
        }

        const data = await response.json();
        displayLicenseDetails(data.license);

        // Ensure the machine block is displayed
        document.getElementById('machines-list-block').style.display = 'block';

        await machinesLoaded;

        // Scroll to the license details block
        const licenseDetailsBlock = document.getElementById('license-details-block');
        licenseDetailsBlock.setAttribute('data-license-id', licenseId); // Set the data-license-id attribute
        licenseDetailsBlock.scrollIntoView({ behavior: 'smooth' });
    } catch (error) {
        console.error('Error loading license details:', error);
        alert('Failed to load license details. Please try again later.');
    }
}

function confirmDeleteLicense(licenseId) {
    if (confirm('Are you sure you want to delete this license?')) {
        deleteLicense(licenseId);
    }
}

async function deleteLicense(licenseId) {
    try {
        const response = await fetch(`/api/admin/licenses/${licenseId}`, {
            method: 'DELETE',
            headers: {
                'Accept': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error('Failed to delete license');
        }

        const data = await response.json();
        if (data.success) {
            alert('License deleted successfully');
            loadLicenses(); // Refresh the licenses list
        } else {
            alert('Failed to delete license');
        }
    } catch (error) {
        console.error('Error deleting license:', error);
        alert('Failed to delete license. Please try again later.');
    }
}

function filterLicenses() {
    const searchInput = document.getElementById('license-search').value.toLowerCase();
    const statusFilter = document.getElementById('status-filter').value;

    let filtered = searchInput
        ? allLicenses.filter(license =>
            license.name.toLowerCase().includes(searchInput) ||
            license.key.toLowerCase().includes(searchInput))
        : allLicenses;

    if (statusFilter !== 'all') {
        filtered = filtered.filter(license => (license.status || '').toLowerCase() === statusFilter);
    }

    visibleLicenses = filtered;

    renderLicensesFromScratch();
}

// Function to handle different modals
function openCreateLicenseModal() {
    document.getElementById('createLicenseModal').style.display = 'block';
    loadGroups('associatedGroup'); // Specify element ID for license modal
    loadPolicies();
    loadUsers();
}

function closeModal() {
    document.getElementById('createLicenseModal').style.display = 'none';
}

// Modified loadGroups function that maintains compatibility
async function loadGroups(elementId = 'associatedGroup') {
    try {
        const response = await fetch('/api/admin/groups', {
            method: 'GET',
            headers: {
                'Accept': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error('Failed to fetch groups');
        }

        const data = await response.json();
        const groupSelect = document.getElementById(elementId);
        
        if (!groupSelect) {
            console.error(`Element with ID ${elementId} not found`);
            return;
        }

        groupSelect.innerHTML = '<option value="">Select a group</option>';
        data.groups.forEach(group => {
            const option = document.createElement('option');
            option.value = group.id;
            option.textContent = group.name;
            groupSelect.appendChild(option);
        });
    } catch (error) {
        console.error('Error loading groups:', error);
    }
}

async function loadPolicies(elementId = 'associatedPolicy') {
    try {
        const response = await fetch('/api/admin/policies', {
            method: 'GET',
            headers: {
                'Accept': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error('Failed to fetch policies');
        }

        const data = await response.json();
        const policySelect = document.getElementById(elementId);
        policySelect.innerHTML = '<option value="">Select a policy</option>';
        data.policies.forEach(policy => {
            const option = document.createElement('option');
            option.value = policy.id;
            option.textContent = policy.name;
            policySelect.appendChild(option);
        });
    } catch (error) {
        console.error('Error loading policies:', error);
    }
}

// Add debug logging to loadUsers function
async function loadUsers(elementId = 'associatedUser', { regularOnly = false } = {}) {
    try {
        const response = await fetch('/api/admin/users', {
            method: 'GET',
            headers: {
                'Accept': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error('Failed to fetch users');
        }

        const data = await response.json();        
        const userSelect = document.getElementById(elementId);
        if (!userSelect) {
            console.error('Select element not found:', elementId);
            return;
        }

        // Clear existing options
        userSelect.innerHTML = '<option value="">Select a user</option>';

        const users = regularOnly ? data.users.filter(user => user.role === 'user') : data.users;
        const usersWithCallsigns = users.map(user => {
            // First name is optional in Keygen (often unset on admin accounts)
            const name = user.firstName || user.email || user.id;
            const match = name.match(/\((.*?)\)/);
            const displayName = match ? match[1] : name;
            return { id: user.id, displayName };
        });

        usersWithCallsigns.sort((a, b) => a.displayName.localeCompare(b.displayName));

        usersWithCallsigns.forEach(user => {
            const option = document.createElement('option');
            option.value = user.id;
            option.textContent = user.displayName;
            userSelect.appendChild(option);
        });
    } catch (error) {
        console.error('Error loading users:', error);
    }
}

async function createLicense(event) {
    event.preventDefault();

    const licenseName = document.getElementById('licenseName').value;
    const associatedUserId = document.getElementById('associatedUser').value;
    const associatedGroupId = document.getElementById('associatedGroup').value;
    const associatedPolicyId = document.getElementById('associatedPolicy').value;

    const licenseData = {
        name: licenseName,
        policyId: associatedPolicyId,
        groupId: associatedGroupId,
        userId: associatedUserId
    };

    try {
        const response = await fetch('/api/admin/licenses', {
            method: 'POST',
            headers: {
                'Accept': 'application/json',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(licenseData)
        });

        if (!response.ok) {
            throw new Error('Failed to create license');
        }

        const data = await response.json();
        if (data.success) {
            alert('License created successfully');
            closeModal();
            loadLicenses(); // Refresh the licenses list
        } else {
            alert('Failed to create license');
        }
    } catch (error) {
        console.error('Error creating license:', error);
        alert('Failed to create license. Please try again later.');
    }
}

// User creation modal functions
// User modal functions with explicit element ID
function openCreateUserModal() {
    document.getElementById('createUserModal').style.display = 'block';
    loadGroups('userGroup'); // Specify element ID for user modal
}

function closeUserModal() {
    document.getElementById('createUserModal').style.display = 'none';
}

// Add event listener for user creation form
document.getElementById('createUserForm')?.addEventListener('submit', validateUserForm);

function validateUserForm(event) {
    event.preventDefault();
    const form = event.target;
    const email = document.getElementById('userEmail');
    
    if (!email.value.includes('@') || !email.value.includes('.')) {
        email.setCustomValidity('Please enter a valid email address');
        email.reportValidity();
        return false;
    }
    
    email.setCustomValidity('');
    if (form.checkValidity()) {
        createUser(event); // Pass form instead of event
    }
    
    return false;
}

// Add password generation function
function generatePassword(length = 18) {
    const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%&*?';
    return Array.from(crypto.getRandomValues(new Uint32Array(length)))
        .map((x) => chars[x % chars.length])
        .join('');
}

// Modify createUser function
let isSubmitting = false;

async function createUser(event) {
    event.preventDefault();
    
    if (isSubmitting) return;
    isSubmitting = true;
    
    const userData = {
        firstName: document.getElementById('firstName').value,
        userName: document.getElementById('userName').value,
        userEmail: document.getElementById('userEmail').value,
        userpassword: generatePassword(),
        userGroup: document.getElementById('userGroup').value
    };

    try {
        const response = await fetch('/api/admin/createuser', {
            method: 'POST',
            headers: {
                'Accept': 'application/json',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(userData)
        });

        if (!response.ok) throw new Error('Failed to create user');

        const data = await response.json();
        if (data.success) {
            //alert(`User created successfully\nGenerated password: ${userData.userpassword}\nPlease save this password!`);
            alert(`User created successfully`);
            closeUserModal();
            event.target.reset();
        }
    } catch (error) {
        console.error('Error creating user:', error);
        alert('Failed to create user. Please try again later.');
    } finally {
        isSubmitting = false;
    }
}

async function fetchMachines(licenseId) {
    try {
        const response = await fetch('/api/fetchMachines', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json'
            },
            body: JSON.stringify({ licenseId })
        });

        if (!response.ok) {
            throw new Error('Failed to fetch machines');
        }

        const data = await response.json();
        displayMachines(data.machines);
    } catch (error) {
        console.error('Error fetching machines:', error);
        // Write into the tbody rather than replacing the container: the table must survive
        // so later loads can render into it (and the user view has no container at all).
        document.querySelector('#machines-table tbody').innerHTML = `
            <tr>
                <td colspan="5" class="error-message">Failed to load machines. Please try again later.</td>
            </tr>
        `;
    }
}

function displayMachines(machines) {
    const machinesTableBody = document.querySelector('#machines-table tbody');

    if (!machines || machines.length === 0) {
        machinesTableBody.innerHTML = `
            <tr>
                <td colspan="5" class="no-machines">No machines activated</td>
            </tr>
        `;
        return;
    }

    machinesTableBody.innerHTML = machines.map(machine => {
        const ip = machine.ip ? machine.ip.slice(7, -2) : '';
        return `
            <tr>
                <td data-label="ID"><code>${escapeHtml(machine.id.substring(0, 5))}</code></td>
                <td data-label="Name"><code>${escapeHtml(machine.name || '')}</code></td>
                <td data-label="IP"><code>${escapeHtml(ip || '')}</code></td>
                <td data-label="Fingerprint"><code>${escapeHtml(machine.fingerprint || '')}</code></td>
                <td><button data-action="deactivate-machine" data-id="${escapeHtml(machine.id)}" class="btn btn-danger">Deactivate</button></td>
            </tr>
        `;
    }).join('');
}

function displayLicenseDetails(license) {
    const detailsContainer = document.getElementById('license-details-content');
    const licenseDetailsBlock = document.getElementById('license-details-block');

    // Parse the expiry date
    const expiryDate = license.expiry ? new Date(license.expiry) : null;
    const formattedExpiryDate = expiryDate ? expiryDate.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : 'Never';

    detailsContainer.innerHTML = `
        <div class="license-details">
            <p><strong>Name:</strong> <code>${escapeHtml(license.name)}</code></p>
            <p><strong>Key:</strong> <code>${escapeHtml(license.key)}</code></p>
            <p><strong>Status:</strong> <span class="status-badge ${license.status.toLowerCase()}">${escapeHtml(license.status)}</span></p>
            <p><strong>Expiry:</strong> ${formattedExpiryDate}</p>
        </div>
    `;

    licenseDetailsBlock.classList.remove('active', 'inactive', 'other');
    if (license.status.toLowerCase() === 'active') {
        licenseDetailsBlock.classList.add('active');
    } else if (license.status.toLowerCase() === 'inactive') {
        licenseDetailsBlock.classList.add('inactive');
    } else {
        licenseDetailsBlock.classList.add('other');
    }

    licenseDetailsBlock.style.display = 'block';
}

async function deactivateMachine(machineId) {
    const licenseId = document.querySelector('#license-details-block').getAttribute('data-license-id');

    try {
        // Pass licenseId so the server can patch just this license's cached machine list
        // instead of clearing every cached machine list.
        const response = await fetch(`/api/deactivateMachine/${machineId}?licenseId=${encodeURIComponent(licenseId)}`, {
            method: 'DELETE',
            headers: {
                'Accept': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error('Failed to deactivate machine');
        }

        const data = await response.json();
        if (data.success) {
            alert('Machine deactivated successfully');
            // Refresh the machines list
            await fetchMachines(licenseId);
        } else {
            alert('Failed to deactivate machine');
        }
    } catch (error) {
        console.error('Error deactivating machine:', error);
        alert('Failed to deactivate machine. Please try again later.');
    }
}

// Security: Escape HTML to prevent XSS
// Also escapes quotes so the result is safe inside HTML attribute values.
function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function openDeleteUserModal() {
    console.log('Opening delete user modal');
    const modal = document.getElementById('deleteUserModal');
    modal.style.display = 'block';
    loadUsers('userToDelete', { regularOnly: true }); // Never offer admin/staff accounts for deletion
}

function closeDeleteUserModal() {
    document.getElementById('deleteUserModal').style.display = 'none';
}

async function deleteSelectedUser() {
    const userSelect = document.getElementById('userToDelete');
    const userId = userSelect.value;
    
    if (!userId) {
        alert('Please select a user to delete');
        return;
    }

    if (!confirm('Are you sure you want to delete this user? This action cannot be undone.')) {
        return;
    }

    try {
        const response = await fetch(`/api/admin/users/${userId}`, {
            method: 'DELETE',
            headers: {
                'Accept': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error('Failed to delete user');
        }

        const data = await response.json();
        if (data.success) {
            alert('User deleted successfully');
            closeDeleteUserModal();
            // Reload the users list
            loadUsers('userToDelete', { regularOnly: true });
        } else {
            alert('Failed to delete user');
        }
    } catch (error) {
        console.error('Error deleting user:', error);
        alert('Failed to delete user. Please try again later.');
    }
}

async function renewLicense(licenseId) {
    try {
        const response = await fetch(`/api/admin/renewlicense/${licenseId}`, {
            method: 'POST',
            headers: {
                'Accept': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error('Failed to renew license');
        }

        const data = await response.json();
        if (data.success) {
            alert('License renewed successfully');
            loadLicenses(); // Refresh the licenses list

            // Check if the license details block is visible and matches the renewed license ID
            const licenseDetailsBlock = document.getElementById('license-details-block');
            if (licenseDetailsBlock.style.display !== 'none' && licenseDetailsBlock.getAttribute('data-license-id') === licenseId) {
                viewLicenseDetails(licenseId); // Reload the license details
            }
        } else {
            alert('Failed to renew license');
        }
    } catch (error) {
        console.error('Error renewing license:', error);
        alert('Failed to renew license. Please try again later.');
    }
}

// Extend-policy modal: pushes every license in a policy out to a chosen expiry date.
function openExtendPolicyModal() {
    const form = document.getElementById('extendPolicyForm');
    form.reset();
    const dateInput = document.getElementById('extendExpiryDate');
    // Earliest selectable day is tomorrow; the server rejects past/today dates too.
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    dateInput.min = tomorrow.toISOString().slice(0, 10);
    const result = document.getElementById('extendPolicyResult');
    result.hidden = true;
    result.innerHTML = '';
    document.getElementById('extendPolicyModal').style.display = 'block';
    loadPolicyOptions('extendPolicySelect');
}

// Fills a batch modal's policy dropdown, with loading and empty states.
async function loadPolicyOptions(elementId) {
    const policySelect = document.getElementById(elementId);
    policySelect.disabled = true;
    policySelect.innerHTML = '<option value="">Loading policies...</option>';
    await loadPolicies(elementId);
    policySelect.disabled = false;
    // loadPolicies swallows errors and leaves only the placeholder when it fails.
    if (policySelect.options.length <= 1) {
        policySelect.innerHTML = '<option value="">No policies available</option>';
    }
}

function closeExtendPolicyModal() {
    // Don't let the modal be dismissed mid-batch and leave the user guessing.
    if (document.getElementById('extendPolicySubmit').disabled) return;
    document.getElementById('extendPolicyModal').style.display = 'none';
}

async function extendPolicyLicenses(event) {
    event.preventDefault();

    const policySelect = document.getElementById('extendPolicySelect');
    const policyId = policySelect.value;
    const policyName = policySelect.options[policySelect.selectedIndex]?.textContent || '';
    const expiryDate = document.getElementById('extendExpiryDate').value;
    if (!policyId || !expiryDate) return;

    if (!confirm(`Extend all licenses in policy "${policyName}" to expire on ${expiryDate}?`)) {
        return;
    }

    const submit = document.getElementById('extendPolicySubmit');
    const result = document.getElementById('extendPolicyResult');
    submit.disabled = true;
    submit.textContent = 'Processing...';
    result.hidden = false;
    result.textContent = 'Extending licenses, this may take a while for large policies...';

    try {
        const response = await fetch(`/api/admin/policies/${encodeURIComponent(policyId)}/extend`, {
            method: 'POST',
            headers: {
                'Accept': 'application/json',
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ expiryDate })
        });
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            throw new Error(data.error || 'Failed to extend licenses');
        }

        const failedList = (data.failedLicenses || [])
            .map(l => `<li><code>${escapeHtml(l.name || l.id)}</code></li>`)
            .join('');
        result.innerHTML = `
            <p><strong>${data.updated}</strong> of ${data.total} license(s) extended to ${escapeHtml(expiryDate)}.</p>
            <p>${data.skipped} already valid beyond that date (unchanged).</p>
            ${data.failed ? `<p class="error-message">${data.failed} failed:</p><ul>${failedList}</ul>` : ''}
        `;

        if (data.updated > 0) {
            loadLicenses();
            const detailsBlock = document.getElementById('license-details-block');
            const shownId = detailsBlock.getAttribute('data-license-id');
            if (shownId && detailsBlock.style.display !== 'none') viewLicenseDetails(shownId);
        }
    } catch (error) {
        console.error('Error extending policy licenses:', error);
        result.innerHTML = `<p class="error-message">${escapeHtml(error.message)}</p>`;
    } finally {
        submit.disabled = false;
        submit.textContent = 'Extend Licenses';
    }
}

// Deactivate-policy modal: removes every machine from a policy's licenses.
function openDeactivatePolicyModal() {
    // Reopening mid-batch must not wipe the progress message or the selected policy.
    if (document.getElementById('deactivatePolicySubmit').disabled) return;
    const result = document.getElementById('deactivatePolicyResult');
    result.hidden = true;
    result.innerHTML = '';
    document.getElementById('deactivatePolicyModal').style.display = 'block';
    loadPolicyOptions('deactivatePolicySelect');
}

function closeDeactivatePolicyModal() {
    // Don't let the modal be dismissed mid-batch and leave the user guessing.
    if (document.getElementById('deactivatePolicySubmit').disabled) return;
    document.getElementById('deactivatePolicyModal').style.display = 'none';
}

async function deactivatePolicyMachines(event) {
    event.preventDefault();

    const policySelect = document.getElementById('deactivatePolicySelect');
    const policyId = policySelect.value;
    const policyName = policySelect.options[policySelect.selectedIndex]?.textContent || '';
    if (!policyId) return;

    if (!confirm(`Remove ALL machines from every license in policy "${policyName}"? This cannot be undone.`)) {
        return;
    }

    const submit = document.getElementById('deactivatePolicySubmit');
    const result = document.getElementById('deactivatePolicyResult');
    submit.disabled = true;
    submit.textContent = 'Processing...';
    result.hidden = false;
    result.textContent = 'Deactivating machines, this may take a while for large policies...';

    try {
        const response = await fetch(`/api/admin/policies/${encodeURIComponent(policyId)}/machines`, {
            method: 'DELETE',
            headers: {
                'Accept': 'application/json'
            }
        });
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            throw new Error(data.error || 'Failed to deactivate machines');
        }

        const failedList = (data.failedMachines || [])
            .map(m => `<li><code>${escapeHtml(m.name || m.id)}</code> (${escapeHtml(m.licenseName || '')})</li>`)
            .join('');
        result.innerHTML = `
            <p><strong>${data.removed}</strong> of ${data.total} machine(s) removed, across ${data.licenses} license(s) in this policy.</p>
            ${data.failed ? `<p class="error-message">${data.failed} failed:</p><ul>${failedList}</ul>` : ''}
        `;

        if (data.removed > 0) {
            // Refresh the machine list of the license currently on display, if any.
            const shownId = document.getElementById('license-details-block').getAttribute('data-license-id');
            if (shownId) fetchMachines(shownId);
        }
    } catch (error) {
        console.error('Error deactivating policy machines:', error);
        result.innerHTML = `<p class="error-message">${escapeHtml(error.message)}</p>`;
    } finally {
        submit.disabled = false;
        submit.textContent = 'Deactivate Machines';
    }
}

// Buttons carry data-* attributes instead of inline onclick handlers, so server-supplied
// values never end up inside executable attribute code and the CSP can forbid inline script.
const clickActions = {
    'view-license': viewLicenseDetails,
    'deactivate-machine': deactivateMachine,
    'renew-license': renewLicense,
    'delete-license': confirmDeleteLicense,
    'open-create-license': openCreateLicenseModal,
    'open-create-user': openCreateUserModal,
    'close-create-user': closeUserModal,
    'open-delete-user': openDeleteUserModal,
    'close-delete-user': closeDeleteUserModal,
    'delete-selected-user': deleteSelectedUser,
    'open-extend-policy': openExtendPolicyModal,
    'close-extend-policy': closeExtendPolicyModal,
    'open-deactivate-policy': openDeactivatePolicyModal,
    'close-deactivate-policy': closeDeactivatePolicyModal,
};
document.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    const action = button && clickActions[button.dataset.action];
    if (action) action(button.dataset.id);
});
