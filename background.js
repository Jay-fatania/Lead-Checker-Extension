const ADMISSIONS_ORIGIN = "https://admissions.paruluniversity.ac.in";
const REQUIRED_SESSION_COOKIES = ["XSRF-TOKEN", "parul_university_session"];

chrome.action.onClicked.addListener(async (tab) => {
    if (tab && tab.id) {
        await chrome.sidePanel.open({ tabId: tab.id });
    }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    handleMessage(message)
        .then((data) => sendResponse({ ok: true, data }))
        .catch((error) => sendResponse({ ok: false, error: error.message }));

    return true;
});

async function handleMessage(message) {
    switch (message && message.type) {
        case "GET_SESSION":
            return getActiveTabSession();
        case "FETCH_CSRF":
            return { csrfToken: await fetchCSRFToken() };
        case "CHECK_LEAD":
            return checkLead(message.payload);
        default:
            throw new Error("Unknown extension request.");
    }
}

async function getActiveTabSession() {
    const tab = await getActiveTab();
    console.log("🚀 ~ getActiveTabSession ~ tab:", tab)
    const tabUrl = validateAdmissionsUrl(tab.url);
    console.log("🚀 ~ getActiveTabSession ~ tabUrl:", tabUrl)
    const cookies = await getAdmissionsCookies(tabUrl);
    console.log("🚀 ~ getActiveTabSession ~ cookies:", cookies)
    const cookieMap = Object.fromEntries(cookies.map((cookie) => [cookie.name, cookie.value]));
    console.log("🚀 ~ getActiveTabSession ~ cookieMap:", cookieMap)
    const missingCookies = REQUIRED_SESSION_COOKIES.filter((name) => !cookieMap[name]);
    console.log("🚀 ~ getActiveTabSession ~ missingCookies:", missingCookies)

    return {
        activeTabUrl: tabUrl.href,
        isLoggedIn: missingCookies.length === 0,
        missingCookies,
        cookieNames: cookies.map((cookie) => cookie.name),
        xsrfToken: cookieMap["XSRF-TOKEN"] || null,
    };
}

async function getAdmissionsCookies(tabUrl) {
    const cookieGroups = await Promise.all([
        chrome.cookies.getAll({ url: tabUrl.href }),
        chrome.cookies.getAll({ url: ADMISSIONS_ORIGIN }),
        chrome.cookies.getAll({ domain: tabUrl.hostname }),
    ]);

    const cookiesByKey = new Map();

    cookieGroups.flat().forEach((cookie) => {
        const key = `${cookie.storeId}:${cookie.domain}:${cookie.path}:${cookie.name}`;
        cookiesByKey.set(key, cookie);
    });

    return Array.from(cookiesByKey.values());
}

async function getActiveTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab || !tab.url) {
        throw new Error("Could not read the active tab. Open Parul Admin and try again.");
    }

    return tab;
}

function validateAdmissionsUrl(rawUrl) {
    const url = new URL(rawUrl);

    if (url.origin !== ADMISSIONS_ORIGIN) {
        throw new Error("Open admissions.paruluniversity.ac.in in the active tab first.");
    }

    return url;
}

async function fetchCSRFToken() {
    const res = await fetch(`${ADMISSIONS_ORIGIN}/admin/lead/add`, {
        credentials: "include",
        headers: {
            Accept: "text/html,application/xhtml+xml",
        },
    });

    if (!res.ok) {
        throw new Error(`Could not load CSRF token. Server returned ${res.status}.`);
    }

    const html = await res.text();
    const match = html.match(/name=["']csrf-token["']\s+content=["']([^"']+)["']/i);

    if (!match) {
        throw new Error("Could not find CSRF token. Please refresh/login to Parul Admin.");
    }

    return match[1];
}

async function checkLead(payload = {}) {
    const { phone, csrfToken, xsrfToken } = payload;

    if (!phone) {
        throw new Error("Phone number is missing.");
    }

    if (!csrfToken || !xsrfToken) {
        throw new Error("Session token is missing. Please login again.");
    }

    const res = await fetch(`${ADMISSIONS_ORIGIN}/admin/lead/add/contact/verify`, {
        method: "POST",
        credentials: "include",
        headers: {
            Accept: "text/html, */*; q=0.01",
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "X-Requested-With": "XMLHttpRequest",
            "X-CSRF-TOKEN": csrfToken,
            "X-XSRF-TOKEN": decodeURIComponent(xsrfToken),
        },
        body: new URLSearchParams({
            _token: csrfToken,
            phone,
            country_code: "+91",
            email: "",
        }),
    });

    const html = await res.text();

    if (!res.ok) {
        throw new Error(`Lead check failed for ${phone}. Server returned ${res.status}.`);
    }

    const existsMatch = html.match(/Lead Already Exists:?\s*#?(\d+)?/i);

    if (html.includes("Lead Already Exists") || existsMatch) {
        return {
            status: "EXISTS",
            leadId: existsMatch && existsMatch[1] ? existsMatch[1] : null,
        };
    }

    return { status: "NEW", leadId: null };
}
