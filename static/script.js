document.addEventListener("DOMContentLoaded", () => {

  // ─── State ───────────────────────────────────────────────────────────────────
  let token              = localStorage.getItem("ff_token") || null;
  let currentUser        = null;
  let allImages          = [];
  let selectedIds        = new Set();
  let selectedImagesOrdered = []; // ordered array of full image objects
  let tableSize          = 3;
  let tableOrder         = [];
  let slideshowInterval;
  let currentSlideshowId = null;
  let isCustomizing      = false;
  let originalStyles     = {};
  const movableButtons   = ["loadImagesBtn", "customizeBtn", "uploadNewBtn"];

  // ─── Helpers ─────────────────────────────────────────────────────────────────
  const esc = s => String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");

  function toast(msg, type = "") {
    const t = document.getElementById("toast");
    t.textContent = msg; t.className = `toast ${type}`;
    t.classList.remove("hidden");
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.add("hidden"), 2800);
  }
  function rebuildSectionTabs() {
    const filterBar = document.getElementById("sectionFilterBar");
    const modalSelect = document.getElementById("modalSectionSelect");
    if (!filterBar || !modalSelect) return;

    // 1. Find all unique sections present in your images
    const sections = [...new Set(allImages.map(img => img.section).filter(Boolean))];

    // 2. Reset UI to default (All Images)
    filterBar.innerHTML = '<button class="section-tab active" data-filter="All Images">All Images</button>';
    modalSelect.innerHTML = '<option value="All Images">All Images (Default)</option>';

    // 3. Add each unique section back to the filter bar and the upload dropdown
    sections.forEach(section => {
        if (section !== "All Images") {
            // Add to Filter Tabs
            const btn = document.createElement('button');
            btn.className = 'section-tab';
            btn.setAttribute('data-filter', section);
            btn.textContent = section;
            filterBar.appendChild(btn);

            // Add to Modal Dropdown
            modalSelect.add(new Option(section, section));
        }
    });
}
  function sectionExists(name) {
    return !!document.querySelector(`#modalSectionSelect option[value="${name}"]`);
}

function updateSectionUI(name) {
    const select = document.getElementById("modalSectionSelect");
    const filterBar = document.getElementById("sectionFilterBar");

    // Add to dropdown
    select.add(new Option(name, name));

    // Add to filter tabs
    const btn = document.createElement('button');
    btn.className = 'section-tab';
    btn.setAttribute('data-filter', name);
    btn.textContent = name;
    filterBar.appendChild(btn);
}

function closeSectionModal() {
    document.getElementById("sectionModal").classList.add('hidden');
    document.getElementById("newSectionInput").value = '';
    document.getElementById("imageInput").value = '';
    pendingFiles = [];
}

  function showScreen(id) {
    document.querySelectorAll(".screen").forEach(s => {
      s.classList.remove("active"); s.classList.add("hidden");
    });
    const el = document.getElementById(id);
    el.classList.remove("hidden"); el.classList.add("active");
  }

  function api(url, opts = {}) {
    opts.headers = opts.headers || {};
    if (token) opts.headers["Authorization"] = `Bearer ${token}`;
    return fetch(url, opts);
  }

  function updateSelCount() {
    const el = document.getElementById("selectionCount");
    if (el) el.textContent = selectedIds.size ? `${selectedIds.size} image${selectedIds.size > 1 ? "s" : ""} selected` : "";
  }

  // ─── Boot ────────────────────────────────────────────────────────────────────
  async function boot() {
    if (!token) { showScreen("screen-auth"); return; }
    try {
      const res = await api("/api/me");
      if (!res.ok) throw new Error();
      currentUser = await res.json();
      onLoggedIn();
    } catch {
      token = null; localStorage.removeItem("ff_token");
      showScreen("screen-auth");
    }
  }
  boot();
document.addEventListener('click', e => {
    if (e.target.classList.contains('section-tab')) {
        // Update active class
        document.querySelectorAll('.section-tab').forEach(t => t.classList.remove('active'));
        e.target.classList.add('active');

        // Filter the grid
        const filter = e.target.dataset.filter;
        renderGrid(filter);
    }
});
  async function onLoggedIn() {
    const lbl = document.getElementById("userLabel");
    if (lbl) lbl.textContent = `Hi, ${currentUser.username}`;
    showScreen("screen-upload");
    await loadImageLibrary();
    await applyUserLayout();
  }

  // ─── Auth tabs ────────────────────────────────────────────────────────────────
  document.querySelectorAll(".auth-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".auth-tab").forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      const t = tab.dataset.tab;
      document.getElementById("tab-login").classList.toggle("hidden",  t !== "login");
      document.getElementById("tab-signup").classList.toggle("hidden", t !== "signup");
    });
  });

  ["loginEmail","loginPassword"].forEach(id =>
    document.getElementById(id).addEventListener("keydown", e => { if (e.key === "Enter") document.getElementById("loginBtn").click(); })
  );
  ["signupUsername","signupEmail","signupPassword"].forEach(id =>
    document.getElementById(id).addEventListener("keydown", e => { if (e.key === "Enter") document.getElementById("signupBtn").click(); })
  );

  // ─── Login ────────────────────────────────────────────────────────────────────
  document.getElementById("loginBtn").addEventListener("click", async () => {
    const email    = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;
    const errEl    = document.getElementById("loginError");
    errEl.classList.add("hidden");
    if (!email || !password) { errEl.textContent = "Please fill in all fields."; errEl.classList.remove("hidden"); return; }
    try {
      const res  = await fetch("/api/login", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({email, password}) });
      const data = await res.json();
      if (!res.ok) { errEl.textContent = data.error; errEl.classList.remove("hidden"); return; }
      token = data.token; currentUser = data.user;
      localStorage.setItem("ff_token", token);
      onLoggedIn();
    } catch { errEl.textContent = "Something went wrong."; errEl.classList.remove("hidden"); }
  });

  // ─── Signup ───────────────────────────────────────────────────────────────────
  document.getElementById("signupBtn").addEventListener("click", async () => {
    const username = document.getElementById("signupUsername").value.trim();
    const email    = document.getElementById("signupEmail").value.trim();
    const password = document.getElementById("signupPassword").value;
    const errEl    = document.getElementById("signupError");
    errEl.classList.add("hidden");
    if (!username || !email || !password) { errEl.textContent = "Please fill in all fields."; errEl.classList.remove("hidden"); return; }
    try {
      const res  = await fetch("/api/signup", { method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({username, email, password}) });
      const data = await res.json();
      if (!res.ok) { errEl.textContent = data.error; errEl.classList.remove("hidden"); return; }
      token = data.token; currentUser = data.user;
      localStorage.setItem("ff_token", token);
      onLoggedIn();
    } catch { errEl.textContent = "Something went wrong."; errEl.classList.remove("hidden"); }
  });

  // ─── Logout ───────────────────────────────────────────────────────────────────
  document.getElementById("logoutBtn").addEventListener("click", () => {
    token = null; currentUser = null;
    localStorage.removeItem("ff_token");
    allImages = []; selectedIds.clear(); selectedImagesOrdered = [];
    movableButtons.forEach(id => { const b = document.getElementById(id); if (b) b.removeAttribute("style"); });
    showScreen("screen-auth");
  });


  // ─── Find this in your Image Library section ──────────────────────────────────
async function loadImageLibrary() {
    try {
        const res = await api("/api/images");
        const data = await res.json();
        
        // Ensure we are handling the data format correctly
        allImages = data.images || data; 

        // 1. Create the buttons (like 'dummy', 'work', etc)
        syncButtonsWithDatabase(); 

        // 2. Draw the images for the default 'All Images' section
        renderGrid("All Images"); 
        
    } catch (err) {
        console.error("Critical Load Error:", err);
        toast("Could not load images from server", "error");
    }
}
function renderGrid(filterSection = "All Images") {
    const gridDiv = document.getElementById("gridDiv");
    if (!gridDiv) return;

    gridDiv.innerHTML = ""; // Clear the current view

    const filtered = allImages.filter(img => {
        // Normalizing to handle any case sensitivity issues
        const imgSection = img.section || "All Images";
        return imgSection === filterSection;
    });

    if (filtered.length === 0) {
        // If no images, show the upload prompt/empty state
        document.getElementById("uploadPrompt")?.classList.remove("has-images");
    } else {
        document.getElementById("uploadPrompt")?.classList.add("has-images");
        filtered.forEach(imgData => addImageToGrid(imgData));
    }
}function syncButtonsWithDatabase() {
    const filterBar = document.getElementById("sectionFilterBar");
    if (!filterBar) return;

    // Get unique sections, ensuring "All Images" is always at the start
    let sections = [...new Set(allImages.map(img => img.section || "All Images"))];
    
    filterBar.innerHTML = ""; 

    sections.forEach(secName => {
        const btn = document.createElement("button");
        btn.className = "section-tab";
        if (secName === "All Images") btn.classList.add("active");
        
        btn.textContent = secName;
        btn.setAttribute("data-filter", secName);
        filterBar.appendChild(btn);
    });
}

// Add this ONE listener to the PARENT (the bar) so it works for all new buttons
document.getElementById("sectionFilterBar")?.addEventListener("click", (e) => {
    if (e.target.classList.contains("section-tab")) {
        // UI Update
        document.querySelectorAll(".section-tab").forEach(b => b.classList.remove("active"));
        e.target.classList.add("active");

        // Logic Update
        renderGrid(e.target.getAttribute("data-filter"));
    }
});function rebuildSectionTabs() {
    const filterBar = document.getElementById("sectionFilterBar");
    if (!filterBar) return;

    // 1. Find all unique sections present in your images (e.g. ["Work", "Personal"])
    const uniqueSections = [...new Set(allImages.map(img => img.section).filter(Boolean))];

    // 2. Start with the default button
    filterBar.innerHTML = '<button class="section-tab active" data-filter="All Images">All Images</button>';

    // 3. Add a button for every section found in the database
    uniqueSections.forEach(section => {
        if (section !== "All Images") {
            const btn = document.createElement('button');
            btn.className = 'section-tab';
            btn.setAttribute('data-filter', section);
            btn.textContent = section;
            filterBar.appendChild(btn);
        }
    });
}// Update your existing renderGrid to look like this:
// Listen for clicks on any section tab (even ones created after page load)
document.addEventListener('click', (e) => {
    if (e.target.classList.contains('section-tab')) {
        // 1. Visual Switch: Remove 'active' from all, add to clicked
        document.querySelectorAll('.section-tab').forEach(btn => btn.classList.remove('active'));
        e.target.classList.add('active');

        // 2. Functional Switch: Filter the grid
        const selectedSection = e.target.getAttribute('data-filter');
        renderGrid(selectedSection);
    }
});

// Update your renderGrid function to support the filter
/*function renderGrid(filterSection = "All Images") {
    const gridDiv = document.getElementById("gridDiv");
    gridDiv.innerHTML = "";
    const prompt = document.getElementById("uploadPrompt");
    // 🟢 The "Magic" Filter:
    const filtered = allImages.filter(img => {
       
        // Otherwise, only show images that match the clicked section
        return img.section === filterSection;
    });

    if (filtered.length === 0) {
        prompt.classList.remove("has-images");
    } else {
        prompt.classList.add("has-images");
        // Only loop through the FILTERED list, not the whole library
        filtered.forEach(imgData => addImageToGrid(imgData));
    }
}*/
  function addImageToGrid(imgData) {
    const gridDiv    = document.getElementById("gridDiv");
    const uploadDate = imgData.uploaded
      ? new Date(imgData.uploaded).toLocaleDateString("en-GB", {day:"2-digit", month:"short", year:"numeric"})
      : "";
    const wrapper = document.createElement("div");
    wrapper.className = "grid-item"; wrapper.dataset.id = imgData.id;
    if (selectedIds.has(imgData.id)) wrapper.classList.add("selected");

    const img = document.createElement("img");
    img.src = imgData.image_url; img.title = imgData.filename;

    const delBtn = document.createElement("button");
    delBtn.className = "grid-delete-btn"; delBtn.textContent = "✕"; delBtn.title = "Delete from library";
    delBtn.addEventListener("click", async e => {
      e.stopPropagation();
      if (!confirm(`Delete "${imgData.filename}" from your library?`)) return;
      try {
        const res = await api(`/api/images/${imgData.id}`, { method:"DELETE" });
        if (!res.ok) throw new Error("Delete failed");
        allImages = allImages.filter(im => im.id !== imgData.id);
        selectedIds.delete(imgData.id); renderGrid();
        toast("Image deleted", "success");
      } catch (err) { toast("Delete failed: " + err.message, "error"); }
    });

    const info = document.createElement("div");
    info.className = "grid-info";
    info.innerHTML = `<span class="grid-fname">${esc(imgData.filename)}</span><span class="grid-date">${uploadDate}</span>`;

    wrapper.addEventListener("click", () => {
      if (selectedIds.has(imgData.id)) {
        selectedIds.delete(imgData.id);
        selectedImagesOrdered = selectedImagesOrdered.filter(im => im.id !== imgData.id);
        wrapper.classList.remove("selected");
      } else {
        selectedIds.add(imgData.id);
        selectedImagesOrdered.push(imgData);
        wrapper.classList.add("selected");
      }
      updateSelCount();
    });

    wrapper.appendChild(img); wrapper.appendChild(delBtn); wrapper.appendChild(info);
    gridDiv.appendChild(wrapper);
  }

  // ─── Upload ───────────────────────────────────────────────────────────────────
  // Use a delegated click so it works even when button is repositioned by customization
  document.addEventListener("click", e => {
    if (e.target && e.target.id === "uploadNewBtn" && !isCustomizing) {
      document.getElementById("imageInput").click();
    }
  });

 // Step 1: When user selects files, show the modal instead of uploading
document.getElementById("imageInput").addEventListener("change", e => {
    pendingFiles = Array.from(e.target.files);
    if (!pendingFiles.length) return;
    
    // Open the section selection modal
    document.getElementById("sectionModal").classList.remove('hidden');
});

// Step 2: Handle the actual upload when "Confirm" is clicked in the modal
document.getElementById("confirmUploadBtn").addEventListener("click", async () => {
    const selectedExisting = document.getElementById("modalSectionSelect").value;
    const createdNew = document.getElementById("newSectionInput").value.trim();
    
    // Determine which section name to use
    const finalSection = (createdNew !== "") ? createdNew : selectedExisting;

    // If it's a new section, add it to the UI (dropdown and filters)
    if (createdNew !== "" && !sectionExists(createdNew)) {
        updateSectionUI(createdNew);
    }

    // Now, perform the actual upload to the server
    await uploadImagesToServer(pendingFiles, finalSection);

    // Clean up
    closeSectionModal();
});

// Step 3: The actual API call function
async function uploadImagesToServer(files, sectionName) {
    toast("Uploading to " + sectionName + "…");
    
    const formData = new FormData();
    files.forEach(f => formData.append("images", f));
    
    // We send the section name to the server so the backend knows where to save them
    formData.append("section", sectionName); 

    try {
        const res = await api("/api/upload", { method: "POST", body: formData });
        const data = await res.json();
        
        if (!res.ok) throw new Error(data.error || "Upload failed");

        // Add the section tag to the returned image data from server
        data.uploaded.forEach(img => {
            img.section = sectionName; // Tag the image locally
            allImages.unshift(img);
        });

        renderGrid();
        toast(`${data.uploaded.length} image(s) added to ${sectionName}`, "success");
    } catch (err) {
        toast("Upload failed: " + err.message, "error");
    }
}

  const uploadZone = document.getElementById("uploadZone");
  uploadZone.addEventListener("dragover",  e => { e.preventDefault(); uploadZone.classList.add("drag-over"); });
  uploadZone.addEventListener("dragleave", () => uploadZone.classList.remove("drag-over"));
  uploadZone.addEventListener("drop", e => {
    e.preventDefault(); uploadZone.classList.remove("drag-over");
    document.getElementById("imageInput").files = e.dataTransfer.files;
    document.getElementById("imageInput").dispatchEvent(new Event("change"));
  });

  // ─── Load selected → Arrange ──────────────────────────────────────────────────
  document.getElementById("loadImagesBtn").addEventListener("click", () => {
    if (isCustomizing) return;
    if (selectedIds.size === 0) return toast("Select at least one image first.");
    loadSelectedImages();
  });

  function makeDraggableImg(img) {
    $(img).draggable({
      revert: "invalid", cursor: "grabbing", zIndex: 9999,
      helper: function() {
        return $("<img>").attr("src", img.src).css({
          width:"80px", height:"80px", objectFit:"cover",
          borderRadius:"6px", opacity:0.85, pointerEvents:"none", display:"block"
        }).data("storedAs", img.dataset.storedAs).data("filename", img.dataset.filename);
      }
    });
  }

  function populatePool(images) {
    const div = document.getElementById("selectedImages");
    div.innerHTML = "";
    images.forEach(imgData => {
      const img = document.createElement("img");
      img.src = imgData.image_url;
      img.title = imgData.filename || "";
      img.dataset.storedAs = imgData.stored_as;
      img.dataset.filename  = imgData.filename;
      div.appendChild(img);
      makeDraggableImg(img);
    });
  }

  function loadSelectedImages() {
    // Use ordered array — preserves selection order
    const selected = selectedImagesOrdered.filter(im => selectedIds.has(im.id));
    populatePool(selected);
    tableSize  = parseInt(document.getElementById("tableSizeInput").value) || 3;
    tableOrder = Array(tableSize).fill(null);
    generateTable(tableSize);
    showScreen("screen-arrange");
  }

  // ─── Back ─────────────────────────────────────────────────────────────────────
  document.getElementById("backBtn").addEventListener("click", () => {
    clearInterval(slideshowInterval);
    document.getElementById("slideContainer").classList.add("hidden");
    showScreen("screen-upload");
  });

  // ─── Generate Table ───────────────────────────────────────────────────────────
  document.getElementById("generateTableBtn").addEventListener("click", () => {
    tableSize = parseInt(document.getElementById("tableSizeInput").value) || 3;
    if (!tableOrder || tableOrder.length !== tableSize) tableOrder = Array(tableSize).fill(null);
    generateTable(tableSize);
  });

  function generateTable(size) {
    const tableDiv = document.getElementById("tableDiv");
    tableDiv.innerHTML = "";
    for (let i = 0; i < size; i++) {
      const cell = document.createElement("div");
      cell.classList.add("table-cell"); cell.dataset.index = i;
      const ph = document.createElement("span");
      ph.className = "cell-placeholder"; ph.textContent = `Slide ${i + 1}`;
      cell.appendChild(ph);

      $(cell).droppable({
        accept: "#selectedImages img", tolerance: "intersect", hoverClass: "drop-hover",
        drop(event, ui) {
          const src      = ui.helper.attr("src");
          const storedAs = ui.helper.data("storedAs");
          const filename = ui.helper.data("filename");
          $(this).empty();
          const img = document.createElement("img");
          img.src = src;
          img.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:8px;display:block;";
          $(this).append(img);
          const lbl = document.createElement("div");
          lbl.className = "cell-label"; lbl.textContent = `Slide ${i + 1}`;
          $(this).append(lbl);
          tableOrder[i] = { url: src, stored_as: storedAs, filename };
        }
      });

      if (tableOrder[i]) {
        cell.innerHTML = "";
        const img = document.createElement("img");
        img.src = tableOrder[i].url;
        img.style.cssText = "width:100%;height:100%;object-fit:cover;border-radius:8px;display:block;";
        cell.appendChild(img);
        const lbl = document.createElement("div");
        lbl.className = "cell-label"; lbl.textContent = `Slide ${i + 1}`;
        cell.appendChild(lbl);
      }
      tableDiv.appendChild(cell);
    }
  }

  // ─── Slideshow playback ───────────────────────────────────────────────────────
  document.getElementById("createSlideshowBtn").addEventListener("click", () => {
    const validSlides = tableOrder.filter(Boolean);
    if (!validSlides.length) return toast("Drag at least one image into the slides first.");
    const delay = parseInt(document.getElementById("delayInput").value) || 1000;
    clearInterval(slideshowInterval);
    const container = document.getElementById("slideContainer");
    container.querySelectorAll("img").forEach(i => i.remove());
    validSlides.forEach(s => {
      const img = document.createElement("img"); img.src = s.url; container.appendChild(img);
    });
    container.classList.remove("hidden");
    const slides = Array.from(container.querySelectorAll("img"));
    let current = 0; slides[current].classList.add("active");
    slideshowInterval = setInterval(() => {
      slides[current].classList.remove("active");
      current = (current + 1) % slides.length;
      slides[current].classList.add("active");
    }, delay);
  });

  document.getElementById("stopSlideshowBtn").addEventListener("click", () => {
    clearInterval(slideshowInterval);
    document.getElementById("slideContainer").classList.add("hidden");
  });

  // ─── Save Slideshow ───────────────────────────────────────────────────────────
  document.getElementById("saveToServerBtn").addEventListener("click", async () => {
    const validSlides = tableOrder
      .map((s, i) => s ? { position: i, stored_as: s.stored_as, filename: s.filename } : null)
      .filter(Boolean);
    if (!validSlides.length) return toast("Add at least one slide before saving.");
    const name  = document.getElementById("slideshowName").value.trim() || "Untitled";
    const delay = parseInt(document.getElementById("delayInput").value) || 1000;
    // Save ordered selected images — IDs + metadata to restore pool on reload
    const selectedImagesData = selectedImagesOrdered
      .filter(im => selectedIds.has(im.id))
      .map(im => ({ id: im.id, image_url: im.image_url, stored_as: im.stored_as, filename: im.filename }));
    try {
      const res  = await api("/api/slideshow", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ id: currentSlideshowId || undefined, name, delay, slides: validSlides, selected_images: selectedImagesData }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      currentSlideshowId = data.id;
      toast("Slideshow saved!", "success");
    } catch (err) { toast("Save failed: " + err.message, "error"); }
  });

  // ─── Slideshow Library Panel ──────────────────────────────────────────────────
  document.getElementById("openLibraryBtn").addEventListener("click", openLibrary);
  document.getElementById("closeLibraryBtn").addEventListener("click", closeLibrary);
  document.getElementById("libraryOverlay").addEventListener("click", closeLibrary);

  async function openLibrary() {
    document.getElementById("libraryPanel").classList.remove("hidden");
    document.getElementById("libraryOverlay").classList.remove("hidden");
    await refreshLibrary();
  }
  function closeLibrary() {
    document.getElementById("libraryPanel").classList.add("hidden");
    document.getElementById("libraryOverlay").classList.add("hidden");
  }

  async function refreshLibrary() {
    const list = document.getElementById("libraryList");
    list.innerHTML = `<p class="empty-msg">Loading…</p>`;
    try {
      const res  = await api("/api/slideshow");
      const data = await res.json();
      if (!data.length) { list.innerHTML = `<p class="empty-msg">No slideshows saved yet.</p>`; return; }
      list.innerHTML = "";
      data.forEach(show => {
        const card = document.createElement("div"); card.className = "library-card";
        const date   = new Date(show.updated).toLocaleDateString();
        const thumbs = show.slides.slice(0, 4).map(s => `<img src="${s.image_url}" alt="">`).join("");
        card.innerHTML = `
          <div class="library-card-name">${esc(show.name)}</div>
          <div class="library-card-meta">${show.slides.length} slides · ${show.delay}ms · ${date}</div>
          <div class="library-card-thumb">${thumbs}</div>
          <div class="card-actions">
            <button class="btn-load"   data-id="${show.id}">↓ Load</button>
            <button class="btn-delete" data-id="${show.id}">✕ Delete</button>
          </div>`;
        list.appendChild(card);
      });
      list.querySelectorAll(".btn-load").forEach(btn =>
        btn.addEventListener("click", () => loadSlideshow(btn.dataset.id)));
      list.querySelectorAll(".btn-delete").forEach(btn =>
        btn.addEventListener("click", () => deleteSlideshow(btn.dataset.id)));
    } catch (err) { list.innerHTML = `<p class="empty-msg">Failed to load: ${err.message}</p>`; }
  }

  async function loadSlideshow(id) {
    try {
      const res  = await api(`/api/slideshow/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      currentSlideshowId = data.id;
      tableSize  = data.slides.length;
      tableOrder = data.slides.map(s => ({ url: s.image_url, stored_as: s.filename, filename: s.filename }));

      document.getElementById("delayInput").value     = data.delay;
      document.getElementById("slideshowName").value  = data.name;
      document.getElementById("tableSizeInput").value = tableSize;

      // ── Left pool ────────────────────────────────────────────────────────────
      // Restore exactly the selected images in the exact order they were selected
      const savedImages = data.selected_images || [];

      let poolImages;
      if (savedImages.length > 0 && typeof savedImages[0] === "object") {
        // New format: array of {id, image_url, stored_as, filename} objects
        poolImages = savedImages;
        // Restore selectedIds and ordered array
        selectedIds.clear();
        selectedImagesOrdered = [];
        savedImages.forEach(im => {
          selectedIds.add(im.id);
          selectedImagesOrdered.push(im);
        });
        // Highlight correct images in grid
        document.querySelectorAll(".grid-item").forEach(w => {
          w.classList.toggle("selected", selectedIds.has(w.dataset.id));
        });
        updateSelCount();
      } else if (savedImages.length > 0) {
        // Old format: array of IDs — match against library
        const idSet = new Set(savedImages);
        poolImages = allImages.filter(im => idSet.has(im.id));
        selectedIds.clear();
        selectedImagesOrdered = [];
        poolImages.forEach(im => { selectedIds.add(im.id); selectedImagesOrdered.push(im); });
        document.querySelectorAll(".grid-item").forEach(w => {
          w.classList.toggle("selected", idSet.has(w.dataset.id));
        });
        updateSelCount();
      } else {
        // Fallback for old slideshows with no saved selection
        poolImages = data.slides.map(s => ({
          id: s.id, image_url: s.image_url,
          stored_as: s.filename, filename: s.filename, uploaded: ""
        }));
      }
      populatePool(poolImages);

      // Right table = restored saved slide arrangement (completely separate from pool)
      generateTable(tableSize);

      closeLibrary();
      showScreen("screen-arrange");
      toast("Slideshow loaded!", "success");
    } catch (err) { toast("Load failed: " + err.message, "error"); }
  }

  async function deleteSlideshow(id) {
    if (!confirm("Delete this slideshow?")) return;
    try {
      const res = await api(`/api/slideshow/${id}`, { method:"DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      toast("Deleted.", "success"); await refreshLibrary();
    } catch (err) { toast("Delete failed: " + err.message, "error"); }
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // ─── CUSTOMIZATION ────────────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════════════════

  function closeCustomizePopup() { document.getElementById("customizePopup").classList.add("hidden"); }

  document.getElementById("customizeBtn").addEventListener("click", () => {
    if (!isCustomizing) document.getElementById("customizePopup").classList.remove("hidden");
  });

  // 1. Start Customizing
  document.getElementById("startCustomizeBtn").addEventListener("click", () => {
    closeCustomizePopup(); startCustomization();
  });

  // 2. Load Customization — show list of saved layouts
  document.getElementById("loadCustomizationBtn").addEventListener("click", async () => {
    closeCustomizePopup(); await openLoadCustomizationModal();
  });

  // 3. Load Default — reset positions
  document.getElementById("loadDefaultBtn").addEventListener("click", () => {
    closeCustomizePopup();
    movableButtons.forEach(id => { const btn = document.getElementById(id); if (btn) btn.removeAttribute("style"); });
    toast("Default layout applied.", "success");
  });

  // 4. Maybe Later
  document.getElementById("maybeLaterBtn").addEventListener("click", closeCustomizePopup);

  // ─── Load Customization Modal ─────────────────────────────────────────────────
  document.getElementById("closeLoadCustomizationBtn").addEventListener("click", () => {
    document.getElementById("loadCustomizationModal").classList.add("hidden");
  });

  async function openLoadCustomizationModal() {
    document.getElementById("loadCustomizationModal").classList.remove("hidden");
    const list = document.getElementById("customizationList");
    list.innerHTML = `<p class="empty-msg">Loading…</p>`;
    try {
      const res  = await api("/api/customization");
      const data = await res.json();
      if (!data.length) {
        list.innerHTML = `<p class="empty-msg">No layouts saved yet. Use "Start Customizing" to create one.</p>`;
        return;
      }
      list.innerHTML = "";
      data.forEach(cust => {
        const card = document.createElement("div");
        card.className = "cust-card" + (cust.is_active ? " cust-card--active" : "");
        const date = new Date(cust.created).toLocaleString();
        const keys = Object.keys(cust.layout);
        card.innerHTML = `
          <div class="cust-card-top">
            <div>
              <div class="cust-card-name">
                ${esc(cust.name)}
                ${cust.is_active ? '<span class="cust-badge">Active</span>' : ''}
              </div>
              <div class="cust-card-date">${date} · ${keys.length} button${keys.length !== 1 ? "s" : ""}</div>
            </div>
            <div class="cust-card-actions">
              <button class="btn-apply-cust btn-sm" data-id="${cust.id}">Apply</button>
              <button class="btn-del-cust btn-icon" data-id="${cust.id}" title="Delete">✕</button>
            </div>
          </div>`;
        list.appendChild(card);
      });

      list.querySelectorAll(".btn-apply-cust").forEach(btn => {
        btn.addEventListener("click", async () => {
          const cid  = btn.dataset.id;
          const cust = data.find(c => c.id === cid);
          try {
            await api(`/api/customization/${cid}/activate`, { method:"POST" });
            if (cust) applyLayout(cust.layout);
            document.getElementById("loadCustomizationModal").classList.add("hidden");
            toast("Layout applied!", "success");
          } catch { toast("Could not apply layout.", "error"); }
        });
      });

      list.querySelectorAll(".btn-del-cust").forEach(btn => {
        btn.addEventListener("click", async () => {
          if (!confirm("Delete this layout?")) return;
          try {
            await api(`/api/customization/${btn.dataset.id}`, { method:"DELETE" });
            await openLoadCustomizationModal();
            toast("Layout deleted.", "success");
          } catch { toast("Could not delete.", "error"); }
        });
      });
    } catch { list.innerHTML = `<p class="empty-msg">Failed to load layouts.</p>`; }
  }

  function applyLayout(layout) {
    Object.keys(layout).forEach(id => {
      const btn = document.getElementById(id);
      if (btn && layout[id] && layout[id].position) {
        btn.style.position = layout[id].position;
        btn.style.top      = layout[id].top;
        btn.style.left     = layout[id].left;
        btn.style.width    = layout[id].width;
        btn.style.height   = layout[id].height;
      }
    });
  }

  async function applyUserLayout() {
    try {
      const res  = await api("/api/customization/active");
      const data = await res.json();
      if (data.layout && Object.keys(data.layout).length) applyLayout(data.layout);
    } catch {}
  }

  // ─── Customize mode ───────────────────────────────────────────────────────────
  function startCustomization() {
    if (isCustomizing) return;
    isCustomizing = true;
    document.getElementById("customizeActions").classList.remove("hidden");
    movableButtons.forEach(id => {
      const btn = document.getElementById(id); if (!btn) return;
      const rect = btn.getBoundingClientRect();
      originalStyles[id] = btn.getAttribute("style");
      Object.assign(btn.style, {
        position:"fixed", top:rect.top+"px", left:rect.left+"px",
        width:rect.width+"px", height:rect.height+"px",
        zIndex:"1000", cursor:"move",
        boxShadow:"0 0 0 2px var(--accent), 0 4px 16px rgba(200,240,80,.2)"
      });
      makeDraggableCustom(btn);
      makeResizable(btn);
      btn.addEventListener("click", stopClick, true);
    });
  }

  function stopClick(e) { if (isCustomizing) { e.stopImmediatePropagation(); e.preventDefault(); } }

  function makeDraggableCustom(element) {
    let ox=0, oy=0, dragging=false;
    element.addEventListener("mousedown", e => {
      if (!isCustomizing) return;
      dragging=true; ox=e.clientX-element.offsetLeft; oy=e.clientY-element.offsetTop;
      document.addEventListener("mousemove", drag); document.addEventListener("mouseup", stopDrag);
    });
    function drag(e) { if (!dragging) return; element.style.left=(e.clientX-ox)+"px"; element.style.top=(e.clientY-oy)+"px"; }
    function stopDrag() { dragging=false; document.removeEventListener("mousemove",drag); document.removeEventListener("mouseup",stopDrag); }
  }

  function makeResizable(element) {
    const r = document.createElement("div");
    Object.assign(r.style, { width:"12px", height:"12px", background:"var(--accent)", position:"absolute", right:"0", bottom:"0", cursor:"se-resize", borderRadius:"2px", zIndex:"10001" });
    element.appendChild(r);
    let resizing=false;
    r.addEventListener("mousedown", e => {
      e.stopPropagation(); resizing=true;
      document.addEventListener("mousemove", resize); document.addEventListener("mouseup", stopResize);
    });
    function resize(e) { if (!resizing) return; const rc=element.getBoundingClientRect(); element.style.width=(e.clientX-rc.left)+"px"; element.style.height=(e.clientY-rc.top)+"px"; }
    function stopResize() { resizing=false; document.removeEventListener("mousemove",resize); document.removeEventListener("mouseup",stopResize); }
  }

  function cleanupCustomizeMode(keepPositions) {
    movableButtons.forEach(id => {
      const btn = document.getElementById(id); if (!btn) return;
      btn.style.cursor    = "";
      btn.style.boxShadow = "";
      btn.removeEventListener("click", stopClick, true);
      const resizer = btn.querySelector("div[style*='se-resize']");
      if (resizer) btn.removeChild(resizer);
      if (!keepPositions) {
        if (originalStyles[id]) btn.setAttribute("style", originalStyles[id]);
        else btn.removeAttribute("style");
      }
    });
    isCustomizing = false;
    document.getElementById("customizeActions").classList.add("hidden");
  }

  function collectLayout() {
    const layout = {};
    movableButtons.forEach(id => {
      const btn = document.getElementById(id); if (!btn) return;
      layout[id] = { position:btn.style.position, top:btn.style.top, left:btn.style.left, width:btn.style.width, height:btn.style.height };
    });
    return layout;
  }

  // Button 1: Save Customization — apply to page only, no DB
  document.getElementById("applyCustomizeBtn").addEventListener("click", () => {
    cleanupCustomizeMode(true);
    toast("Customization applied to page!", "success");
  });

  // Button 2: Save Layout — apply to page AND save to DB
  document.getElementById("saveCustomizeBtn").addEventListener("click", async () => {
    const layout = collectLayout();
    cleanupCustomizeMode(true);
    const layoutName = prompt("Name this layout:", "My Layout " + new Date().toLocaleDateString());
    if (layoutName === null) return;
    try {
      const res = await api("/api/customization", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ name: layoutName || "My Layout", layout })
      });
      if (!res.ok) throw new Error();
      toast(`Layout "${layoutName || "My Layout"}" saved!`, "success");
    } catch { toast("Could not save layout.", "error"); }
  });

  // Button 3: Cancel — revert all changes
  document.getElementById("cancelCustomizeBtn").addEventListener("click", () => {
    cleanupCustomizeMode(false);
    toast("Changes cancelled.", "");
  });

  // ─── My Layouts Panel ────────────────────────────────────────────────────────
  document.getElementById("openCustomizationBtn").addEventListener("click", openCustomizationPanel);
  document.getElementById("closeCustomizationBtn").addEventListener("click", closeCustomizationPanel);
  document.getElementById("customizationOverlay").addEventListener("click", closeCustomizationPanel);

  async function openCustomizationPanel() {
    document.getElementById("customizationPanel").classList.remove("hidden");
    document.getElementById("customizationOverlay").classList.remove("hidden");
    await refreshCustomizationPanel();
  }
  function closeCustomizationPanel() {
    document.getElementById("customizationPanel").classList.add("hidden");
    document.getElementById("customizationOverlay").classList.add("hidden");
  }

  async function refreshCustomizationPanel() {
    const preview = document.getElementById("customizationPreview");
    preview.innerHTML = `<p class="empty-msg">Loading…</p>`;
    try {
      const res  = await api("/api/customization");
      const data = await res.json();
      const active = data.find(c => c.is_active);
      if (!data.length) {
        preview.innerHTML = `<p class="empty-msg">No layout saved yet. Use ⊹ Customize to create one.</p>`;
        return;
      }
      preview.innerHTML = "";
      const layout = active ? active.layout : (data[0] ? data[0].layout : {});
      Object.keys(layout).forEach(id => {
        const l   = layout[id];
        const row = document.createElement("div"); row.className = "cust-row";
        const name = id.replace(/Btn$/,"").replace(/([A-Z])/g," $1").trim();
        row.innerHTML = `<span class="cust-btn-name">${name}</span><span class="cust-btn-pos">top:${parseInt(l.top)||0}px · left:${parseInt(l.left)||0}px</span>`;
        preview.appendChild(row);
      });
    } catch { preview.innerHTML = `<p class="empty-msg">Failed to load layout.</p>`; }
  }

  document.getElementById("loadSavedLayoutBtn").addEventListener("click", async () => {
    closeCustomizationPanel(); await openLoadCustomizationModal();
  });

  document.getElementById("resetLayoutBtn").addEventListener("click", () => {
    if (!confirm("Reset to default positions?")) return;
    movableButtons.forEach(id => { const btn = document.getElementById(id); if (btn) btn.removeAttribute("style"); });
    closeCustomizationPanel();
    toast("Layout reset to default.", "success");
  });

});
