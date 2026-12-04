// ==========================================
// URL WEB APP GOOGLE APPS SCRIPT ANDA
// ==========================================
const API_URL = "https://script.google.com/macros/s/AKfycbz-OFiyRuTdlC3IxuuRLZVgyBC6hgBKfRQs2chq45MG8HTSl8utPC-rgL2kDr9NEXv6rA/exec";
const MAX_PRESENSI_TOTAL = 60;

function isTrustedGasUrl(urlStr) {
    try {
        const parsed = new URL(String(urlStr || "").trim());
        return parsed.protocol === "https:" && parsed.hostname === "script.google.com" && parsed.pathname.includes("/macros/s/");
    } catch (_) {
        return false;
    }
}

function appData() {
    return {
        loading: true,
        submitting: false,
        activeTab: 'beranda',
        isAdmin: false,
        adminToken: '',
        logoClickCount: 0,
        logoClickTimer: null,

        showLoginModal: false,
        showAddModal: false,
        showPresensiModal: false,

        adminPasswordInput: '',
        selectedDesa: '',
        selectedKelompok: '',
        selectedActivity: null,

        monitoringFilterActId: 'all',
        evalMode: 'kegiatan',
        selectedEvalActivity: 'all',
        selectedEvalMonth: 'all',

        masterWilayah: {},
        activities: [],
        presensiList: [],

        formActivity: { nama: '', tanggalRaw: '', waktu: '', tempat: '' },
        formPresensi: { hadir: '', izin: '', alfa: '' },

        initData() {
            const savedToken = sessionStorage.getItem('kmm_presensi_token');
            if (savedToken && savedToken.length >= 16) {
                this.adminToken = savedToken;
                this.isAdmin = true;
            }

            const savedDesa = localStorage.getItem('kmm_selected_desa');
            const savedKelompok = localStorage.getItem('kmm_selected_kelompok');
            if (typeof savedDesa === 'string') this.selectedDesa = savedDesa;
            if (typeof savedKelompok === 'string') this.selectedKelompok = savedKelompok;

            this.$watch('selectedDesa', val => localStorage.setItem('kmm_selected_desa', String(val || '')));
            this.$watch('selectedKelompok', val => localStorage.setItem('kmm_selected_kelompok', String(val || '')));

            this.$watch('activeTab', tab => {
                if (tab === 'evaluasi' && !this.isAdmin) {
                    this.activeTab = 'beranda';
                }
            });

            window.addEventListener('keydown', (e) => {
                if (e.ctrlKey && e.altKey && (e.key === 'm' || e.key === 'M')) {
                    e.preventDefault();
                    this.showLoginModal = true;
                }
            });

            this.fetchServerData();
        },

        handleLogoClick() {
            this.logoClickCount++;
            clearTimeout(this.logoClickTimer);
            if (this.logoClickCount >= 5) {
                this.logoClickCount = 0;
                this.showLoginModal = true;
            } else {
                this.logoClickTimer = setTimeout(() => { this.logoClickCount = 0; }, 2000);
            }
        },

        get availableKelompok() {
            return (this.selectedDesa && Array.isArray(this.masterWilayah[this.selectedDesa]))
                ? this.masterWilayah[this.selectedDesa]
                : [];
        },

        get filteredMonitoringActivities() {
            if (this.monitoringFilterActId === 'all') return this.activities;
            return this.activities.filter(a => String(a.id) === String(this.monitoringFilterActId));
        },

        getTotalKelompokCount() {
            let total = 0;
            for (const desa in this.masterWilayah) {
                if (Array.isArray(this.masterWilayah[desa])) {
                    total += this.masterWilayah[desa].length;
                }
            }
            return total;
        },

        formatTanggalIndo(val) {
            if (!val) return '';
            const strVal = String(val).trim();

            if (/^\d{4}-\d{2}-\d{2}/.test(strVal)) {
                const dateObj = new Date(strVal);
                if (!isNaN(dateObj.getTime())) {
                    const namaHari = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
                    const namaBulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

                    const hariStr = namaHari[dateObj.getDay()];
                    const tglStr = dateObj.getDate();
                    const bulanStr = namaBulan[dateObj.getMonth()];
                    const tahunStr = dateObj.getFullYear();

                    return `${hariStr}, ${tglStr} ${bulanStr} ${tahunStr}`;
                }
            }
            return strVal;
        },

        updateFormattedDate() {
            if (!this.formActivity.tanggalRaw) {
                this.formActivity.waktu = '';
                return;
            }
            const parts = this.formActivity.tanggalRaw.split('-').map(Number);
            if (parts.length !== 3 || parts.some(n => !Number.isInteger(n))) {
                this.formActivity.waktu = '';
                return;
            }
            const [year, month, day] = parts;
            const dateObj = new Date(year, month - 1, day);
            if (isNaN(dateObj.getTime())) {
                this.formActivity.waktu = '';
                return;
            }
            const namaHari = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
            const namaBulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

            const hariStr = namaHari[dateObj.getDay()];
            const bulanStr = namaBulan[dateObj.getMonth()];
            this.formActivity.waktu = `${hariStr}, ${day} ${bulanStr} ${year}`;
        },

        extractMonthYear(waktuStr) {
            if (!waktuStr) return 'Lainnya';
            const daftarBulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
            for (const bln of daftarBulan) {
                if (waktuStr.includes(bln)) {
                    const yearMatch = waktuStr.match(/\b20\d{2}\b/);
                    return yearMatch ? `${bln} ${yearMatch[0]}` : bln;
                }
            }
            return 'Lainnya';
        },

        get availableMonths() {
            const setBulan = new Set();
            this.activities.forEach(act => {
                setBulan.add(this.extractMonthYear(act.waktu));
            });
            return Array.from(setBulan);
        },

        get filteredEvalPresensi() {
            if (this.evalMode === 'kegiatan') {
                if (this.selectedEvalActivity === 'all') return this.presensiList;
                return this.presensiList.filter(p => String(p.kegiatanId) === String(this.selectedEvalActivity));
            }
            if (this.selectedEvalMonth === 'all') return this.presensiList;
            const matchingActIds = this.activities
                .filter(act => this.extractMonthYear(act.waktu) === this.selectedEvalMonth)
                .map(act => String(act.id));
            return this.presensiList.filter(p => matchingActIds.includes(String(p.kegiatanId)));
        },

        get evalStats() {
            const list = this.filteredEvalPresensi;
            const hadir = list.reduce((sum, item) => sum + (Number(item.hadir) || 0), 0);
            const izin = list.reduce((sum, item) => sum + (Number(item.izin) || 0), 0);
            const alfa = list.reduce((sum, item) => sum + (Number(item.alfa) || 0), 0);
            const total = hadir + izin + alfa;

            const calcPct = (val) => total > 0 ? ((val / total) * 100).toFixed(1) : '0.0';

            return {
                hadir,
                izin,
                alfa,
                total,
                hadirPct: calcPct(hadir),
                izinPct: calcPct(izin),
                alfaPct: calcPct(alfa)
            };
        },

        get evalTableRows() {
            if (this.evalMode === 'kegiatan') {
                return this.activities.map(act => {
                    const records = this.presensiList.filter(p => String(p.kegiatanId) === String(act.id));
                    const hadir = records.reduce((s, r) => s + (Number(r.hadir) || 0), 0);
                    const izin = records.reduce((s, r) => s + (Number(r.izin) || 0), 0);
                    const alfa = records.reduce((s, r) => s + (Number(r.alfa) || 0), 0);
                    const total = hadir + izin + alfa;
                    const pct = (v) => total > 0 ? ((v / total) * 100).toFixed(1) : '0.0';
                    return {
                        label: `${act.nama} (${act.waktu})`,
                        kelompokCount: `${records.length} / ${this.getTotalKelompokCount()}`,
                        hadir, izin, alfa, total,
                        hadirPct: pct(hadir),
                        izinPct: pct(izin),
                        alfaPct: pct(alfa)
                    };
                });
            }
            return this.availableMonths.map(bln => {
                const actIds = this.activities
                    .filter(a => this.extractMonthYear(a.waktu) === bln)
                    .map(a => String(a.id));
                const records = this.presensiList.filter(p => actIds.includes(String(p.kegiatanId)));
                const hadir = records.reduce((s, r) => s + (Number(r.hadir) || 0), 0);
                const izin = records.reduce((s, r) => s + (Number(r.izin) || 0), 0);
                const alfa = records.reduce((s, r) => s + (Number(r.alfa) || 0), 0);
                const total = hadir + izin + alfa;
                const pct = (v) => total > 0 ? ((v / total) * 100).toFixed(1) : '0.0';
                return {
                    label: bln,
                    kelompokCount: `${records.length} Laporan`,
                    hadir, izin, alfa, total,
                    hadirPct: pct(hadir),
                    izinPct: pct(izin),
                    alfaPct: pct(alfa)
                };
            });
        },

        switchToEvaluasi() {
            if (!this.isAdmin) return;
            this.activeTab = 'evaluasi';
            this.$nextTick(() => this.renderCharts());
        },

        async postToApi(bodyObj) {
            if (!isTrustedGasUrl(API_URL)) {
                throw new Error("Konfigurasi URL API tidak valid.");
            }
            const response = await fetch(API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify(bodyObj)
            });
            if (!response.ok) {
                throw new Error("Respons server tidak berhasil.");
            }
            return response.json();
        },

        async fetchServerData() {
            if (!isTrustedGasUrl(API_URL)) {
                this.loading = false;
                alert('URL API belum dikonfigurasi dengan aman.');
                return;
            }
            this.loading = true;
            try {
                const response = await fetch(`${API_URL}?action=getData`, { cache: 'no-store' });
                if (!response.ok) {
                    throw new Error("Gagal mengambil data.");
                }
                const data = await response.json();
                this.masterWilayah = (data && typeof data.masterWilayah === 'object' && data.masterWilayah !== null)
                    ? data.masterWilayah
                    : {};

                this.activities = Array.isArray(data.activities)
                    ? data.activities.map(act => ({
                        ...act,
                        waktu: this.formatTanggalIndo(act.waktu)
                    }))
                    : [];

                this.presensiList = Array.isArray(data.presensi) ? data.presensi : [];
                if (this.activeTab === 'evaluasi' && this.isAdmin) {
                    this.$nextTick(() => this.renderCharts());
                }
            } catch (error) {
                console.error('fetchServerData error:', error);
                alert('Gagal terhubung ke database Google Sheets.');
            } finally {
                this.loading = false;
            }
        },

        async submitAdminLogin() {
            if (this.submitting) return;
            const pwd = String(this.adminPasswordInput || '').trim();
            if (!pwd) {
                alert('Password wajib diisi.');
                return;
            }
            this.submitting = true;
            try {
                const result = await this.postToApi({ action: 'verifyAdmin', password: pwd });
                if (result.isValid && result.token) {
                    this.isAdmin = true;
                    this.adminToken = String(result.token);
                    sessionStorage.setItem('kmm_presensi_token', this.adminToken);
                    this.showLoginModal = false;
                    this.adminPasswordInput = '';
                    alert('Login Admin Berhasil!');
                } else {
                    alert(result.message || 'Password Salah!');
                }
            } catch (error) {
                console.error('submitAdminLogin error:', error);
                alert('Terjadi kesalahan koneksi.');
            } finally {
                this.submitting = false;
            }
        },

        logoutAdmin() {
            this.isAdmin = false;
            this.adminToken = '';
            sessionStorage.removeItem('kmm_presensi_token');
            this.activeTab = 'beranda';
        },

        openAddActivityModal() {
            if (!this.isAdmin || !this.adminToken) return;
            this.formActivity = { nama: '', tanggalRaw: '', waktu: '', tempat: '' };
            this.showAddModal = true;
        },

        async saveNewActivity() {
            if (!this.isAdmin || !this.adminToken) {
                this.logoutAdmin();
                this.showLoginModal = true;
                return;
            }
            if (!this.formActivity.waktu) {
                this.updateFormattedDate();
            }
            const nama = String(this.formActivity.nama || '').trim().slice(0, 150);
            const tempat = String(this.formActivity.tempat || '').trim().slice(0, 150);
            const waktu = String(this.formActivity.waktu || '').trim().slice(0, 100);

            if (!nama || !waktu || !tempat) {
                alert('Nama kegiatan, tanggal, dan tempat wajib diisi.');
                return;
            }

            this.submitting = true;
            try {
                const result = await this.postToApi({
                    action: 'addActivity',
                    token: this.adminToken,
                    payload: { nama, waktu, tempat }
                });
                if (result.success) {
                    this.showAddModal = false;
                    await this.fetchServerData();
                    alert('Kegiatan berhasil ditambahkan!');
                } else if (result.code === 'UNAUTHORIZED') {
                    this.logoutAdmin();
                    this.showLoginModal = true;
                    alert('Sesi admin habis. Silakan login ulang.');
                } else {
                    alert(result.message || 'Gagal menyimpan kegiatan.');
                }
            } catch (error) {
                console.error('saveNewActivity error:', error);
                alert('Gagal menyimpan kegiatan.');
            } finally {
                this.submitting = false;
            }
        },

        openPresensiModal(act) {
            if (!this.selectedDesa || !this.selectedKelompok) return;
            this.selectedActivity = act;
            const existing = this.getPresensiRecord(act.id, this.selectedDesa, this.selectedKelompok);
            if (existing) {
                this.formPresensi = {
                    hadir: existing.hadir > 0 ? existing.hadir : '',
                    izin: existing.izin > 0 ? existing.izin : '',
                    alfa: existing.alfa > 0 ? existing.alfa : ''
                };
            } else {
                this.formPresensi = { hadir: '', izin: '', alfa: '' };
            }
            this.showPresensiModal = true;
        },

        sanitizeCount(val) {
            if (val === '' || val === null || val === undefined) return 0;
            const num = Math.floor(Number(val));
            if (!Number.isFinite(num) || num < 0) return 0;
            return Math.min(num, MAX_PRESENSI_TOTAL);
        },

        async submitPresensiData() {
            if (this.submitting || !this.selectedActivity || !this.selectedDesa || !this.selectedKelompok) return;

            const hadir = this.sanitizeCount(this.formPresensi.hadir);
            const izin = this.sanitizeCount(this.formPresensi.izin);
            const alfa = this.sanitizeCount(this.formPresensi.alfa);

            if ((hadir + izin + alfa) > MAX_PRESENSI_TOTAL) {
                alert(`Total Hadir, Izin, dan Alfa maksimal ${MAX_PRESENSI_TOTAL}.`);
                return;
            }

            this.submitting = true;

            const payload = {
                kegiatanId: String(this.selectedActivity.id),
                desa: String(this.selectedDesa).trim(),
                kelompok: String(this.selectedKelompok).trim(),
                hadir,
                izin,
                alfa
            };

            try {
                const result = await this.postToApi({ action: 'submitPresensi', payload });
                if (result.success) {
                    this.showPresensiModal = false;
                    await this.fetchServerData();
                    alert('Presensi berhasil tersimpan!');
                } else {
                    alert(result.message || 'Gagal menyimpan presensi.');
                }
            } catch (error) {
                console.error('submitPresensiData error:', error);
                alert('Gagal menyimpan presensi.');
            } finally {
                this.submitting = false;
            }
        },

        getPresensiRecord(kegiatanId, desa, kelompok) {
            return this.presensiList.find(p => String(p.kegiatanId) === String(kegiatanId) && p.desa === desa && p.kelompok === kelompok);
        },

        getFilledCount(kegiatanId) {
            return this.presensiList.filter(p => String(p.kegiatanId) === String(kegiatanId)).length;
        },

        renderCharts() {
            if (!this.isAdmin || typeof Chart === 'undefined') return;
            const stats = this.evalStats;
            const list = this.filteredEvalPresensi;

            const ctx1 = document.getElementById('attendanceChart');
            if (ctx1) {
                if (window.myAttChart) window.myAttChart.destroy();
                window.myAttChart = new Chart(ctx1, {
                    type: 'doughnut',
                    data: {
                        labels: [
                            `Hadir (${stats.hadirPct}%)`,
                            `Izin (${stats.izinPct}%)`,
                            `Alfa (${stats.alfaPct}%)`
                        ],
                        datasets: [{
                            data: [stats.hadir, stats.izin, stats.alfa],
                            backgroundColor: ['#059669', '#f59e0b', '#e11d48'],
                            borderWidth: 2,
                            borderColor: '#ffffff'
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: {
                            legend: { position: 'bottom' }
                        }
                    }
                });
            }

            const desaNames = Object.keys(this.masterWilayah);
            const dataHadirDesa = desaNames.map(d => list.filter(p => p.desa === d).reduce((s, r) => s + (Number(r.hadir) || 0), 0));
            const dataIzinDesa = desaNames.map(d => list.filter(p => p.desa === d).reduce((s, r) => s + (Number(r.izin) || 0), 0));
            const dataAlfaDesa = desaNames.map(d => list.filter(p => p.desa === d).reduce((s, r) => s + (Number(r.alfa) || 0), 0));

            const ctx2 = document.getElementById('desaChart');
            if (ctx2) {
                if (window.myDesaChart) window.myDesaChart.destroy();
                window.myDesaChart = new Chart(ctx2, {
                    type: 'bar',
                    data: {
                        labels: desaNames,
                        datasets: [
                            { label: 'Hadir', data: dataHadirDesa, backgroundColor: '#059669', borderRadius: 4 },
                            { label: 'Izin', data: dataIzinDesa, backgroundColor: '#f59e0b', borderRadius: 4 },
                            { label: 'Alfa', data: dataAlfaDesa, backgroundColor: '#e11d48', borderRadius: 4 }
                        ]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        scales: {
                            x: { stacked: true },
                            y: { stacked: true, beginAtZero: true }
                        },
                        plugins: {
                            legend: { position: 'bottom' }
                        }
                    }
                });
            }
        }
    };
}
