const uploadArea = document.getElementById("uploadArea");
const fileInput = document.getElementById("file");
const fileNameEl = document.getElementById("fileName");
const startBtn = document.getElementById("start");
const statusEl = document.getElementById("status");
const progressBar = document.getElementById("progressBar");
const progressFill = document.getElementById("progressFill");

uploadArea.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", () => {
    if (fileInput.files[0]) {
        fileNameEl.textContent = fileInput.files[0].name;
        uploadArea.classList.add("has-file");
    }
});

startBtn.addEventListener("click", async () => {
    try {
        await runLeadCheck();
    } catch (error) {
        showStatus(error.message, "error");
    } finally {
        startBtn.disabled = false;
    }
});

async function runLeadCheck() {
    const file = fileInput.files[0];

    if (!file) {
        throw new Error("Please upload an Excel or CSV file first.");
    }

    startBtn.disabled = true;
    progressBar.classList.remove("active");
    progressFill.style.width = "0%";
    showStatus("Reading file...");

    const rows = await readRows(file);
    const leads = rows
        .map((row) => ({
            row,
            phone: normalizePhone(row.phone || row.mobile || row.Phone || row.Mobile || Object.values(row)[0]),
        }))
        .filter((lead) => lead.phone);

    if (leads.length === 0) {
        throw new Error("No phone numbers found. Add a phone or mobile column and try again.");
    }

    showStatus("Reading cookies from the active tab...");
    const session = await sendMessage("GET_SESSION");
console.log("Session data:", session);
    if (!session.isLoggedIn) {
        throw new Error(`Please login to Parul Admin first. Missing: ${session.missingCookies.join(", ")}`);
    }

    showStatus("Getting CSRF token...");
    const { csrfToken } = await sendMessage("FETCH_CSRF");

    showStatus("Processing leads...");
    progressBar.classList.add("active");

    const results = [];

    for (let i = 0; i < leads.length; i += 1) {
        const { row, phone } = leads[i];
        const result = await checkSingleLead(phone, csrfToken, session.xsrfToken);

        results.push({
            ...row,
            phone,
            status: result.status,
            leadId: result.leadId || "",
            error: result.error || "",
        });

        updateProgress(i + 1, leads.length);
        showStatus(`Checked ${i + 1}/${leads.length}: ${phone}`);

        await sleep(300);
    }

    downloadResults(results);
    showStatus("Done. Results downloaded as lead_results.xlsx", "done");
}

async function readRows(file) {
    const data = await file.arrayBuffer();
    const workbook = XLSX.read(data, { type: "array" });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];

    return XLSX.utils.sheet_to_json(sheet, { defval: "" });
}

async function checkSingleLead(phone, csrfToken, xsrfToken) {
    try {
        return await sendMessage("CHECK_LEAD", { phone, csrfToken, xsrfToken });
    } catch (error) {
        return {
            status: "ERROR",
            leadId: null,
            error: error.message,
        };
    }
}

function sendMessage(type, payload = {}) {
    return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ type, payload }, (response) => {
            const runtimeError = chrome.runtime.lastError;
console.log(`Message response for ${type}:`, response, runtimeError);
            if (runtimeError) {
                reject(new Error(runtimeError.message));
                return;
            }

            if (!response || !response.ok) {
                reject(new Error((response && response.error) || "Extension request failed."));
                return;
            }

            resolve(response.data);
        });
    });
}

function normalizePhone(value) {
    const phone = String(value || "").trim();

    if (!phone) {
        return "";
    }

    return phone.replace(/[^\d+]/g, "");
}

function downloadResults(results) {
    const newSheet = XLSX.utils.json_to_sheet(results);
    const newBook = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(newBook, newSheet, "Results");
    XLSX.writeFile(newBook, "lead_results.xlsx");
}

function updateProgress(done, total) {
    progressFill.style.width = `${Math.round((done / total) * 100)}%`;
}

function showStatus(message, className = "") {
    statusEl.className = className;
    statusEl.innerText = message;
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
