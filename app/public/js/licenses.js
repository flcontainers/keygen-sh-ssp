document.addEventListener('DOMContentLoaded', function() {
    // Check and clean URL parameters
    cleanURLParameters();
    // Existing initialization code
    loadLicenses();

    document.getElementById('license-search')?.addEventListener('keyup', filterLicenses);

    // Close modal when clicking the X or outside the modal
    document.querySelector('.close-modal')?.addEventListener('click', closeModal);
    window.addEventListener('click', (event) => {
        const modal = document.getElementById('licenseModal');
        if (event.target === modal) {
            closeModal();
        }
    });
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

async function loadLicenses() {
    try {
        const response = await fetch('/api/user/licenses', {
            method: 'GET',
            headers: {
                'Accept': 'application/json'
            }
        });

        if (!response.ok) {
            throw new Error('Failed to fetch licenses');
        }

        const data = await response.json();
        displayLicenses(data.licenses);
    } catch (error) {
        console.error('Error loading licenses:', error);
        document.querySelector('#licenses-table tbody').innerHTML = `
            <tr>
                <td colspan="4" class="error-message">
                    Failed to load licenses. Please try again later.
                </td>
            </tr>
        `;
    }
}

function displayLicenses(licenses) {
    const licensesTableBody = document.querySelector('#licenses-table tbody');

    if (!licenses || licenses.length === 0) {
        licensesTableBody.innerHTML = `
            <tr>
                <td colspan="4" class="no-licenses">No licenses found</td>
            </tr>
        `;
        return;
    }

    licensesTableBody.innerHTML = licenses.map(license => {
        const status = license.status || 'UNKNOWN';
        const statusLower = status.toLowerCase();
        const statusClass = statusLower === 'active' ? 'active' : statusLower === 'inactive' ? 'inactive' : 'other';
        return `
        <tr>
            <td data-label="Name"><code>${escapeHtml(license.name)}</code></td>
            <td data-label="Key"><code>${escapeHtml(license.key)}</code></td>
            <td data-label="Status"><span class="status-badge ${statusClass}">${escapeHtml(status)}</span></td>
            <td><button data-action="view-license" data-id="${escapeHtml(license.id)}" class="btn btn-primary">View</button></td>
        </tr>
    `;
    }).join('');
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
        // deactivateMachine reads this back to refresh the machine list
        licenseDetailsBlock.setAttribute('data-license-id', licenseId);
        licenseDetailsBlock.scrollIntoView({ behavior: 'smooth' });
    } catch (error) {
        console.error('Error loading license details:', error);
        alert('Failed to load license details. Please try again later.');
    }
}

function filterLicenses() {
    const searchInput = document.getElementById('license-search').value.toLowerCase();
    const licensesTableBody = document.querySelector('#licenses-table tbody');
    const rows = licensesTableBody.getElementsByTagName('tr');

    for (let i = 0; i < rows.length; i++) {
        const cells = rows[i].getElementsByTagName('td');
        const name = cells[0].textContent.toLowerCase();
        const key = cells[1].textContent.toLowerCase();

        if (name.includes(searchInput) || key.includes(searchInput)) {
            rows[i].style.display = '';
        } else {
            rows[i].style.display = 'none';
        }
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
    try {
        const response = await fetch(`/api/deactivateMachine/${machineId}`, {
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
            const licenseId = document.querySelector('#license-details-block').getAttribute('data-license-id');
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


// Buttons carry data-* attributes instead of inline onclick handlers, so server-supplied
// values never end up inside executable attribute code and the CSP can forbid inline script.
const clickActions = {
    'view-license': viewLicenseDetails,
    'deactivate-machine': deactivateMachine,
};
document.addEventListener('click', event => {
    const button = event.target.closest('[data-action]');
    const action = button && clickActions[button.dataset.action];
    if (action) action(button.dataset.id);
});
