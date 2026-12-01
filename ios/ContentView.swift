import SwiftUI

private enum API {
    static let baseURL = URL(string: "http://127.0.0.1:8000")!
    static let userID = "u-employee"

    static func request(_ path: String, method: String = "GET", body: [String: Any]? = nil) async throws -> Data {
        var request = URLRequest(url: baseURL.appending(path: path))
        request.httpMethod = method
        request.setValue(userID, forHTTPHeaderField: "X-Demo-User-ID")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let detail = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["detail"] as? String
            throw NSError(domain: "NorthstarHR", code: 1, userInfo: [NSLocalizedDescriptionKey: detail ?? "请求失败"])
        }
        return data
    }

    static func rows(_ path: String) async throws -> [[String: Any]] {
        let data = try await request(path)
        return try JSONSerialization.jsonObject(with: data) as? [[String: Any]] ?? []
    }
}

private enum Tab: String, CaseIterable {
    case home = "首页", attendance = "考勤", directory = "通讯录", approvals = "审批", payslips = "工资单", messages = "消息"
    var icon: String {
        switch self {
        case .home: "house"
        case .attendance: "clock"
        case .directory: "person.2"
        case .approvals: "checkmark.square"
        case .payslips: "doc.text"
        case .messages: "bell"
        }
    }
}

struct ContentView: View {
    @State private var tab: Tab = .home
    @State private var error: String?
    @State private var refreshID = UUID()

    var body: some View {
        TabView(selection: $tab) {
            HomeView(onNavigate: { tab = $0 }).tabItem { Label(Tab.home.rawValue, systemImage: Tab.home.icon) }.tag(Tab.home)
            AttendanceView().tabItem { Label(Tab.attendance.rawValue, systemImage: Tab.attendance.icon) }.tag(Tab.attendance)
            DirectoryView().tabItem { Label(Tab.directory.rawValue, systemImage: Tab.directory.icon) }.tag(Tab.directory)
            ApprovalView().tabItem { Label(Tab.approvals.rawValue, systemImage: Tab.approvals.icon) }.tag(Tab.approvals)
            PayslipView().tabItem { Label(Tab.payslips.rawValue, systemImage: Tab.payslips.icon) }.tag(Tab.payslips)
            MessagesView().tabItem { Label(Tab.messages.rawValue, systemImage: Tab.messages.icon) }.tag(Tab.messages)
        }
        .tint(Color(red: 0.12, green: 0.36, blue: 0.31))
        .alert("操作未完成", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("好", role: .cancel) { error = nil }
        } message: { Text(error ?? "") }
        .environment(\.showError, { error = $0 })
        .id(refreshID)
    }
}

private struct DirectoryView: View {
    @State private var employees: [[String: Any]] = []
    @State private var search = ""
    @Environment(\.showError) private var showError

    private var filtered: [[String: Any]] {
        guard !search.isEmpty else { return employees }
        return employees.filter {
            ($0["full_name"] as? String ?? "").localizedCaseInsensitiveContains(search)
                || ($0["department_name"] as? String ?? "").localizedCaseInsensitiveContains(search)
                || ($0["position_title"] as? String ?? "").localizedCaseInsensitiveContains(search)
        }
    }

    var body: some View {
        NavigationStack {
            List {
                ForEach(Array(filtered.enumerated()), id: \.offset) { _, item in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(item["full_name"] as? String ?? "员工").font(.headline)
                        Text("\(item["department_name"] as? String ?? "") · \(item["position_title"] as? String ?? "")")
                            .font(.subheadline).foregroundStyle(.secondary)
                    }.padding(.vertical, 3)
                }
            }
            .overlay {
                if filtered.isEmpty { ContentUnavailableView("没有匹配的员工", systemImage: "person.2") }
            }
            .searchable(text: $search, prompt: "搜索姓名、部门或岗位")
            .navigationTitle("员工通讯录")
            .refreshable { await load() }
            .task { await load() }
        }
    }

    private func load() async {
        do { employees = try await API.rows("/api/directory") }
        catch { showError(error.localizedDescription) }
    }
}

private struct ErrorKey: EnvironmentKey { static let defaultValue: (String) -> Void = { _ in } }
private extension EnvironmentValues { var showError: (String) -> Void { get { self[ErrorKey.self] } set { self[ErrorKey.self] = newValue } } }

private struct HomeView: View {
    var onNavigate: (Tab) -> Void
    @State private var messages: [[String: Any]] = []
    @State private var punches: [[String: Any]] = []
    @State private var corrections: [[String: Any]] = []
    @State private var learningPlans: [[String: Any]] = []
    @State private var month = Calendar.current.dateInterval(of: .month, for: .now)?.start ?? .now
    @State private var selectedDay = Calendar.current.startOfDay(for: .now)
    @State private var sheet: HomeSheet?
    @Environment(\.showError) private var showError

    private let weekdays = ["日", "一", "二", "三", "四", "五", "六"]
    private var days: [Date?] {
        let calendar = Calendar.current
        guard let interval = calendar.dateInterval(of: .month, for: month), let count = calendar.range(of: .day, in: .month, for: month)?.count else { return [] }
        let offset = calendar.component(.weekday, from: interval.start) - 1
        return Array(repeating: nil, count: offset) + (0..<count).compactMap { calendar.date(byAdding: .day, value: $0, to: interval.start) as Date? }
    }
    private var selectedPunches: [[String: Any]] { punches.filter { dayKey($0["server_at"] as? String) == selectedDay.formatted(.iso8601.year().month().day().dateSeparator(.dash)) } }
    private var selectedCorrections: [[String: Any]] { corrections.filter { ($0["correction_date"] as? String) == selectedDay.formatted(.iso8601.year().month().day().dateSeparator(.dash)) } }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("你好，今天也辛苦了").font(.title2.bold())
                        Text(Date.now.formatted(date: .complete, time: .omitted)).foregroundStyle(.secondary)
                        HStack(spacing: 12) {
                            Button { Task { await punch("IN") } } label: { Label("上班打卡", systemImage: "sunrise.fill").frame(maxWidth: .infinity, minHeight: 48) }.buttonStyle(.borderedProminent)
                            Button { Task { await punch("OUT") } } label: { Label("下班打卡", systemImage: "sunset.fill").frame(maxWidth: .infinity, minHeight: 48) }.buttonStyle(.bordered)
                        }.padding(.top, 8)
                    }.padding(.vertical, 8)
                }
                Section("考勤日期") {
                    HStack {
                        Button { month = Calendar.current.date(byAdding: .month, value: -1, to: month) ?? month } label: { Image(systemName: "chevron.left") }.accessibilityLabel("上个月")
                        Spacer()
                        Text(month.formatted(.dateTime.year().month())).font(.headline)
                        Spacer()
                        Button { month = Calendar.current.date(byAdding: .month, value: 1, to: month) ?? month } label: { Image(systemName: "chevron.right") }.accessibilityLabel("下个月")
                    }
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 2), count: 7), spacing: 6) {
                        ForEach(weekdays, id: \.self) { Text($0).font(.caption).foregroundStyle(.secondary).frame(maxWidth: .infinity) }
                        ForEach(Array(days.enumerated()), id: \.offset) { _, day in
                            if let day {
                                let key = day.formatted(.iso8601.year().month().day().dateSeparator(.dash))
                                let marked = punches.contains { dayKey($0["server_at"] as? String) == key } || corrections.contains { ($0["correction_date"] as? String) == key }
                                Button { selectedDay = day } label: {
                                    VStack(spacing: 2) {
                                        Text(day.formatted(.dateTime.day())).font(.subheadline)
                                        Circle().fill(marked ? Color.accentColor : .clear).frame(width: 4, height: 4)
                                    }.frame(maxWidth: .infinity, minHeight: 38)
                                        .background(Calendar.current.isDate(day, inSameDayAs: selectedDay) ? Color.accentColor.opacity(0.16) : .clear, in: Circle())
                                }.buttonStyle(.plain).accessibilityLabel(day.formatted(date: .complete, time: .omitted))
                            } else { Color.clear.frame(height: 38) }
                        }
                    }
                    Text(selectedDay.formatted(date: .complete, time: .omitted)).font(.subheadline.weight(.semibold)).padding(.top, 6)
                    ForEach(Array(selectedPunches.enumerated()), id: \.offset) { _, row in
                        Label("\((row["punch_type"] as? String) == "IN" ? "上班打卡" : "下班打卡") · \(shortTime(row["server_at"] as? String))", systemImage: "clock")
                    }
                    ForEach(Array(selectedCorrections.enumerated()), id: \.offset) { _, row in
                        Label("补\((row["punch_type"] as? String) == "IN" ? "上班" : "下班")卡 · \(correctionStatus(row["status"] as? String ?? "PENDING") )", systemImage: "arrow.uturn.backward.circle")
                    }
                    if selectedPunches.isEmpty && selectedCorrections.isEmpty { Text("该日期暂无考勤记录").font(.caption).foregroundStyle(.secondary) }
                }
                Section("快捷办理") {
                    Button { sheet = .leave } label: { Label("请假", systemImage: "calendar.badge.clock") }
                    Button { sheet = .correction } label: { Label("补卡", systemImage: "arrow.uturn.backward.circle") }
                    Button { onNavigate(.attendance) } label: { Label("全部考勤记录", systemImage: "clock") }
                    Button { sheet = .service } label: { Label("联系 HR 服务中心", systemImage: "questionmark.bubble") }
                    Button { onNavigate(.payslips) } label: { Label("查看工资单", systemImage: "doc.text") }
                    Button { onNavigate(.messages) } label: { Label("消息中心（\(messages.count)）", systemImage: "bell") }
                }
                Section("学习计划") {
                    if learningPlans.isEmpty { Text("暂无学习计划").foregroundStyle(.secondary) }
                    ForEach(Array(learningPlans.enumerated()), id: \.offset) { _, plan in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(plan["title"] as? String ?? "学习计划").font(.headline)
                            Text(plan["summary"] as? String ?? "").font(.subheadline).foregroundStyle(.secondary)
                            HStack {
                                Text("\(learningStatus(plan["status"] as? String ?? "ASSIGNED")) · \(plan["estimated_minutes"] as? Int ?? 0) 分钟")
                                if let due = plan["due_date"] as? String, !due.isEmpty { Text("· 截止 \(due)") }
                            }.font(.caption).foregroundStyle(.secondary)
                            if let id = plan["id"] as? String, let status = plan["status"] as? String, status != "COMPLETED" {
                                Button(status == "ASSIGNED" ? "开始学习" : "标记完成") { Task { await updateLearning(id, status == "ASSIGNED" ? "IN_PROGRESS" : "COMPLETED") } }.buttonStyle(.bordered)
                            }
                        }.padding(.vertical, 3)
                    }
                }
            }
            .navigationTitle("Northstar HR")
            .refreshable { await load() }
            .task { await load() }
            .sheet(item: $sheet, onDismiss: { Task { await load() } }) { destination in
                switch destination {
                case .leave: LeaveRequestForm()
                case .correction: AttendanceCorrectionForm()
                case .service: ServiceCenterView()
                }
            }
        }
    }

    private func load() async {
        do {
            async let m = API.rows("/api/messages")
            async let p = API.rows("/api/attendance/punches")
            async let c = API.rows("/api/attendance/corrections")
            async let lp = API.rows("/api/my/learning-plans")
            messages = try await m
            punches = try await p
            corrections = try await c
            learningPlans = try await lp
        } catch { showError(error.localizedDescription) }
    }

    private func punch(_ type: String) async {
        do {
            _ = try await API.request("/api/attendance/punches", method: "POST", body: ["punch_type": type, "client_at": ISO8601DateFormatter().string(from: .now), "idempotency_key": UUID().uuidString])
            await load()
        } catch { showError(error.localizedDescription) }
    }

    private func updateLearning(_ id: String, _ status: String) async {
        do { _ = try await API.request("/api/my/learning-plans/\(id)", method: "PATCH", body: ["status": status]); await load() }
        catch { showError(error.localizedDescription) }
    }
}

private enum HomeSheet: String, Identifiable { case leave, correction, service; var id: String { rawValue } }

private struct LeaveRequestForm: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.showError) private var showError
    @State private var types: [[String: Any]] = []
    @State private var selectedType = ""
    @State private var start = Calendar.current.date(byAdding: .day, value: 1, to: .now) ?? .now
    @State private var end = Calendar.current.date(byAdding: .day, value: 1, to: .now) ?? .now
    @State private var reason = ""
    var body: some View {
        NavigationStack {
            Form {
                Picker("假期类型", selection: $selectedType) { ForEach(Array(types.enumerated()), id: \.offset) { _, item in Text(item["name"] as? String ?? "假期").tag(item["id"] as? String ?? "") } }
                DatePicker("开始", selection: $start)
                DatePicker("结束", selection: $end)
                TextField("请假原因", text: $reason, axis: .vertical).lineLimit(2...4)
                Button("提交请假申请") { Task { await submit() } }.disabled(selectedType.isEmpty || reason.trimmingCharacters(in: .whitespaces).count < 2)
            }.navigationTitle("请假申请").toolbar { ToolbarItem(placement: .topBarTrailing) { Button("关闭") { dismiss() } } }.task { await load() }
        }
    }
    private func load() async {
        do { let data = try await API.request("/api/bootstrap"); types = (try JSONSerialization.jsonObject(with: data) as? [String: Any])?["leave_types"] as? [[String: Any]] ?? []; selectedType = types.first?["id"] as? String ?? "" }
        catch { showError(error.localizedDescription) }
    }
    private func submit() async {
        do { _ = try await API.request("/api/leave-requests", method: "POST", body: ["leave_type_id": selectedType, "start_at": ISO8601DateFormatter().string(from: start), "end_at": ISO8601DateFormatter().string(from: end), "reason": reason]); dismiss() }
        catch { showError(error.localizedDescription) }
    }
}

private struct AttendanceCorrectionForm: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.showError) private var showError
    @State private var workDate = Calendar.current.startOfDay(for: .now)
    @State private var requestedAt = Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: .now) ?? .now
    @State private var punchType = "IN"
    @State private var reason = ""
    var body: some View {
        NavigationStack {
            Form {
                DatePicker("考勤日期", selection: $workDate, in: ...Date.now, displayedComponents: .date)
                Picker("补卡类型", selection: $punchType) { Text("上班卡").tag("IN"); Text("下班卡").tag("OUT") }
                DatePicker("应打卡时间", selection: $requestedAt, displayedComponents: .hourAndMinute)
                TextField("补卡原因", text: $reason, axis: .vertical).lineLimit(2...4)
                Button("提交主管审批") { Task { await submit() } }.disabled(reason.trimmingCharacters(in: .whitespaces).count < 3)
            }.navigationTitle("补卡申请").toolbar { ToolbarItem(placement: .topBarTrailing) { Button("关闭") { dismiss() } } }
        }
    }
    private func submit() async {
        let date = workDate.formatted(.iso8601.year().month().day().dateSeparator(.dash))
        var components = Calendar.current.dateComponents([.hour, .minute], from: requestedAt)
        components.year = Calendar.current.component(.year, from: workDate)
        components.month = Calendar.current.component(.month, from: workDate)
        components.day = Calendar.current.component(.day, from: workDate)
        let time = Calendar.current.date(from: components) ?? workDate
        let formatter = DateFormatter()
        formatter.calendar = Calendar.current
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
        do { _ = try await API.request("/api/attendance/corrections", method: "POST", body: ["correction_date": date, "punch_type": punchType, "requested_at": formatter.string(from: time), "reason": reason]); dismiss() }
        catch { showError(error.localizedDescription) }
    }
}

private func dayKey(_ value: String?) -> String? { guard let value, value.count >= 10 else { return nil }; return String(value.prefix(10)) }
private func shortTime(_ value: String?) -> String { guard let value, value.count >= 16 else { return value ?? "" }; return String(value.suffix(14).prefix(5)) }
private func correctionStatus(_ value: String) -> String { ["PENDING": "待审批", "APPROVED": "已通过", "REJECTED": "已驳回"][value] ?? value }
private func learningStatus(_ value: String) -> String { ["ASSIGNED": "待开始", "IN_PROGRESS": "学习中", "COMPLETED": "已完成"][value] ?? value }

private struct ServiceCenterView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.showError) private var showError
    @State private var requests: [[String: Any]] = []
    @State private var category = "PEOPLE"
    @State private var subject = ""
    @State private var bodyText = ""
    @State private var submitting = false

    private let categories = [
        ("PEOPLE", "人事档案"), ("PAYROLL", "工资单"), ("ATTENDANCE", "考勤假期"),
        ("BENEFITS", "福利"), ("OTHER", "其他"),
    ]

    var body: some View {
        NavigationStack {
            List {
                Section("提交服务请求") {
                    Picker("问题类型", selection: $category) {
                        ForEach(Array(categories.enumerated()), id: \.offset) { _, item in Text(item.1).tag(item.0) }
                    }
                    TextField("主题", text: $subject).textInputAutocapitalization(.sentences)
                    TextEditor(text: $bodyText)
                        .frame(minHeight: 110)
                        .accessibilityLabel("问题描述")
                    Button {
                        Task { await submit() }
                    } label: {
                        if submitting { ProgressView().frame(maxWidth: .infinity) }
                        else { Label("提交给 HR", systemImage: "paperplane") }
                    }
                    .disabled(submitting || subject.trimmingCharacters(in: .whitespacesAndNewlines).count < 2 || bodyText.trimmingCharacters(in: .whitespacesAndNewlines).count < 2)
                }
                Section("我的请求") {
                    ForEach(Array(requests.enumerated()), id: \.offset) { _, item in
                        if let id = item["id"] as? String {
                            NavigationLink {
                                ServiceRequestThreadView(requestID: id)
                            } label: {
                                VStack(alignment: .leading, spacing: 5) {
                                    HStack {
                                        Text(item["subject"] as? String ?? "服务请求").font(.headline)
                                        Spacer()
                                        Text(serviceStatusLabel(item["status"] as? String ?? "OPEN"))
                                            .font(.caption).foregroundStyle(.secondary)
                                    }
                                    Text(item["request_no"] as? String ?? "")
                                        .font(.caption).foregroundStyle(.secondary)
                                }.padding(.vertical, 3)
                            }
                        }
                    }
                    if requests.isEmpty { Text("还没有服务请求").foregroundStyle(.secondary) }
                }
            }
            .navigationTitle("HR 服务中心")
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("完成") { dismiss() } } }
            .refreshable { await load() }
            .task { await load() }
        }
    }

    private func load() async {
        do { requests = try await API.rows("/api/service-requests") }
        catch { showError(error.localizedDescription) }
    }

    private func submit() async {
        submitting = true
        defer { submitting = false }
        do {
            let payload: [String: Any] = ["category": category, "subject": subject, "body": bodyText]
            _ = try await API.request("/api/service-requests", method: "POST", body: payload)
            subject = ""
            bodyText = ""
            await load()
        } catch { showError(error.localizedDescription) }
    }
}

private struct ServiceRequestThreadView: View {
    let requestID: String
    @State private var request: [String: Any] = [:]
    @State private var reply = ""
    @State private var sending = false
    @Environment(\.showError) private var showError

    private var messages: [[String: Any]] { request["messages"] as? [[String: Any]] ?? [] }
    private var isClosed: Bool { (request["status"] as? String) == "CLOSED" }

    var body: some View {
        List {
            Section {
                LabeledContent("状态", value: serviceStatusLabel(request["status"] as? String ?? "OPEN"))
                LabeledContent("请求编号", value: request["request_no"] as? String ?? "")
            }
            Section("对话") {
                ForEach(Array(messages.enumerated()), id: \.offset) { _, item in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(item["sender_name"] as? String ?? "HR").font(.subheadline.weight(.semibold))
                            Spacer()
                            Text(item["created_at"] as? String ?? "").font(.caption2).foregroundStyle(.secondary)
                        }
                        Text(item["body"] as? String ?? "").font(.body).textSelection(.enabled)
                    }.padding(.vertical, 4)
                }
            }
            if !isClosed {
                Section("补充信息") {
                    TextEditor(text: $reply).frame(minHeight: 90).accessibilityLabel("回复内容")
                    Button {
                        Task { await sendReply() }
                    } label: {
                        if sending { ProgressView().frame(maxWidth: .infinity) }
                        else { Label("发送回复", systemImage: "paperplane") }
                    }
                    .disabled(sending || reply.trimmingCharacters(in: .whitespacesAndNewlines).count < 2)
                }
            } else {
                Text("此请求已关闭").foregroundStyle(.secondary)
            }
        }
        .navigationTitle(request["subject"] as? String ?? "服务请求")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
    }

    private func load() async {
        do {
            let data = try await API.request("/api/service-requests/\(requestID)")
            request = try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
        } catch { showError(error.localizedDescription) }
    }

    private func sendReply() async {
        sending = true
        defer { sending = false }
        do {
            _ = try await API.request("/api/service-requests/\(requestID)/messages", method: "POST", body: ["body": reply])
            reply = ""
            await load()
        } catch { showError(error.localizedDescription) }
    }
}

private func serviceStatusLabel(_ status: String) -> String {
    switch status {
    case "OPEN": "待处理"
    case "IN_PROGRESS": "处理中"
    case "WAITING_EMPLOYEE": "待员工补充"
    case "RESOLVED": "已解决"
    case "CLOSED": "已关闭"
    default: status
    }
}

private struct AttendanceView: View {
    @State private var punches: [[String: Any]] = []
    @State private var leaves: [[String: Any]] = []
    @State private var leaveTypes: [[String: Any]] = []
    @State private var selectedLeave = ""
    @State private var start = Calendar.current.date(byAdding: .hour, value: 1, to: .now) ?? .now
    @State private var end = Calendar.current.date(byAdding: .hour, value: 2, to: .now) ?? .now
    @State private var reason = ""
    @Environment(\.showError) private var showError

    var body: some View {
        NavigationStack {
            List {
                Section("打卡") {
                    HStack {
                        Button("上班打卡") { Task { await punch("IN") } }.buttonStyle(.borderedProminent)
                        Button("下班打卡") { Task { await punch("OUT") } }.buttonStyle(.bordered)
                    }
                    ForEach(Array(punches.enumerated()), id: \.offset) { _, row in
                        LabeledContent(row["punch_type"] as? String ?? "打卡", value: row["server_at"] as? String ?? "")
                    }
                }
                Section("请假申请") {
                    Picker("假期类型", selection: $selectedLeave) {
                        ForEach(Array(leaveTypes.enumerated()), id: \.offset) { _, item in
                            Text(item["name"] as? String ?? "假期").tag(item["id"] as? String ?? "")
                        }
                    }
                    DatePicker("开始", selection: $start)
                    DatePicker("结束", selection: $end)
                    TextField("请假原因", text: $reason, axis: .vertical).lineLimit(2...4)
                    Button("提交申请") { Task { await submitLeave() } }.disabled(selectedLeave.isEmpty || reason.trimmingCharacters(in: .whitespaces).count < 2)
                }
                Section("我的请假") {
                    ForEach(Array(leaves.enumerated()), id: \.offset) { _, row in
                        VStack(alignment: .leading) {
                            Text(row["leave_type_name"] as? String ?? "请假")
                            Text("\(row["start_at"] as? String ?? "") – \(row["end_at"] as? String ?? "") · \(row["status"] as? String ?? "")")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    if leaves.isEmpty { Text("暂无请假记录").foregroundStyle(.secondary) }
                }
            }
            .navigationTitle("考勤与假期")
            .refreshable { await load() }
            .task { await load() }
        }
    }

    private func load() async {
        do {
            async let p = API.rows("/api/attendance/punches")
            async let l = API.rows("/api/leave-requests")
            async let b = API.request("/api/bootstrap")
            punches = try await p
            leaves = try await l
            let data = try await b
            let object = try JSONSerialization.jsonObject(with: data) as? [String: Any]
            leaveTypes = object?["leave_types"] as? [[String: Any]] ?? []
            if selectedLeave.isEmpty { selectedLeave = leaveTypes.first?["id"] as? String ?? "" }
        } catch {
            showError(error.localizedDescription)
        }
    }

    private func punch(_ type: String) async {
        do {
            _ = try await API.request("/api/attendance/punches", method: "POST", body: ["punch_type": type, "client_at": ISO8601DateFormatter().string(from: .now), "idempotency_key": UUID().uuidString])
            await load()
        } catch { showError(error.localizedDescription) }
    }

    private func submitLeave() async {
        do {
            _ = try await API.request("/api/leave-requests", method: "POST", body: ["leave_type_id": selectedLeave, "start_at": ISO8601DateFormatter().string(from: start), "end_at": ISO8601DateFormatter().string(from: end), "reason": reason])
            reason = ""
            await load()
        } catch { showError(error.localizedDescription) }
    }
}

private struct ApprovalView: View {
    @State private var leaves: [[String: Any]] = []
    @State private var corrections: [[String: Any]] = []
    @State private var hcRequests: [[String: Any]] = []
    @State private var salaryChanges: [[String: Any]] = []
    @State private var currentUser: [String: Any] = [:]
    @State private var loading = false
    @Environment(\.showError) private var showError

    var body: some View {
        NavigationStack {
            List {
                Section("请假审批") {
                    ForEach(Array(leaves.enumerated()), id: \.offset) { _, item in
                        VStack(alignment: .leading, spacing: 8) {
                            Text(item["employee_name"] as? String ?? "员工请假").font(.headline)
                            Text("\(item["leave_type_name"] as? String ?? "") · \(item["start_at"] as? String ?? "") – \(item["end_at"] as? String ?? "")")
                                .font(.caption).foregroundStyle(.secondary)
                            if (item["status"] as? String) == "PENDING" {
                                HStack {
                                    Button("通过") { Task { await decide("/api/leave-requests/\(item["id"] ?? "")/approve") } }.buttonStyle(.borderedProminent)
                                    Button("驳回", role: .destructive) { Task { await decide("/api/leave-requests/\(item["id"] ?? "")/reject", comment: "暂不批准") } }.buttonStyle(.bordered)
                                }
                            }
                        }.padding(.vertical, 4)
                    }
                    if leaves.isEmpty { Text("暂无待办请假审批").foregroundStyle(.secondary) }
                }
                Section("补卡审批") {
                    ForEach(Array(corrections.enumerated()), id: \.offset) { _, item in
                        VStack(alignment: .leading, spacing: 8) {
                            Text("\(item["full_name"] as? String ?? "员工") · \((item["punch_type"] as? String) == "IN" ? "上班卡" : "下班卡")").font(.headline)
                            Text("\(item["correction_date"] as? String ?? "") \(shortTime(item["requested_at"] as? String)) · \(item["reason"] as? String ?? "")")
                                .font(.caption).foregroundStyle(.secondary)
                            HStack {
                                Button("通过") { Task { await decide("/api/attendance/corrections/\(item["id"] ?? "")/approve") } }.buttonStyle(.borderedProminent)
                                Button("驳回", role: .destructive) { Task { await decide("/api/attendance/corrections/\(item["id"] ?? "")/reject", comment: "请补充有效的打卡说明") } }.buttonStyle(.bordered)
                            }
                        }.padding(.vertical, 4)
                    }
                    if corrections.isEmpty { Text("暂无补卡审批").foregroundStyle(.secondary) }
                }
                Section("HC 审批") {
                    ForEach(Array(hcRequests.enumerated()), id: \.offset) { _, item in
                        VStack(alignment: .leading, spacing: 8) {
                            Text(item["position_title"] as? String ?? "HC 申请").font(.headline)
                            Text("\(item["department_name"] as? String ?? "") · \(item["requested_count"] ?? 0) 人 · \(item["approval_status"] as? String ?? "")")
                                .font(.caption).foregroundStyle(.secondary)
                            if (item["approval_status"] as? String) == "PENDING" {
                                HStack {
                                    Button("通过") { Task { await decide("/api/hc-requests/\(item["id"] ?? "")/approve") } }.buttonStyle(.borderedProminent)
                                    Button("驳回", role: .destructive) { Task { await decide("/api/hc-requests/\(item["id"] ?? "")/reject", comment: "暂不批准") } }.buttonStyle(.bordered)
                                }
                            }
                        }.padding(.vertical, 4)
                    }
                    if hcRequests.isEmpty { Text("暂无 HC 审批").foregroundStyle(.secondary) }
                }
                Section("调薪审批") {
                    ForEach(Array(salaryChanges.enumerated()), id: \.offset) { _, item in
                        VStack(alignment: .leading, spacing: 8) {
                            Text(item["full_name"] as? String ?? "调薪申请").font(.headline)
                            Text("\(item["currency"] as? String ?? "") \(item["old_amount"] ?? "") → \(item["new_amount"] ?? "") · \(item["status"] as? String ?? "")")
                                .font(.caption).foregroundStyle(.secondary)
                            if (item["status"] as? String) == "PENDING" {
                                HStack {
                                    Button("通过") { Task { await decide("/api/salary-changes/\(item["id"] ?? "")/approve") } }.buttonStyle(.borderedProminent)
                                    Button("驳回", role: .destructive) { Task { await decide("/api/salary-changes/\(item["id"] ?? "")/reject", comment: "暂不批准") } }.buttonStyle(.bordered)
                                }
                            }
                        }.padding(.vertical, 4)
                    }
                    if salaryChanges.isEmpty { Text("暂无调薪审批").foregroundStyle(.secondary) }
                }
            }
            .navigationTitle("审批中心")
            .refreshable { await load() }
            .task { await load() }
        }
    }

    private func load() async {
        guard !loading else { return }; loading = true; defer { loading = false }
        do {
            async let bootstrapData = API.request("/api/bootstrap")
            async let leaveRows = API.rows("/api/leave-requests")
            async let correctionRows = API.rows("/api/attendance/corrections")
            async let hcRows = API.rows("/api/hc-requests?status=PENDING")
            let bootstrapObject = try JSONSerialization.jsonObject(with: await bootstrapData) as? [String: Any]
            currentUser = bootstrapObject?["current_user"] as? [String: Any] ?? [:]
            let userID = currentUser["id"] as? String ?? ""
            let role = currentUser["role"] as? String ?? ""
            let isHR = ["hr", "admin"].contains(role)
            let allLeaves = try await leaveRows
            let allCorrections = try await correctionRows
            corrections = allCorrections.filter { ($0["status"] as? String) == "PENDING" && (isHR || ($0["approver_user_id"] as? String) == userID) }
            let allHCRequests = try await hcRows
            leaves = allLeaves.filter {
                ($0["status"] as? String) == "PENDING" && (isHR || ($0["approver_user_id"] as? String) == userID)
            }
            hcRequests = allHCRequests.filter {
                ($0["approval_status"] as? String) == "PENDING" && (isHR || ($0["approver_user_id"] as? String) == userID)
            }
            if isHR || ["manager", "approver"].contains(role) {
                salaryChanges = try await API.rows("/api/salary-changes").filter { ($0["status"] as? String) == "PENDING" }
            } else {
                salaryChanges = []
            }
        } catch { showError(error.localizedDescription) }
    }

    private func decide(_ path: String, comment: String = "") async {
        do { _ = try await API.request(path, method: "POST", body: ["comment": comment]); await load() }
        catch { showError(error.localizedDescription) }
    }
}

private struct PayslipView: View {
    @State private var slips: [[String: Any]] = []
    @State private var selected: [String: Any]?
    @Environment(\.showError) private var showError

    var body: some View {
        NavigationStack {
            List {
                ForEach(Array(slips.enumerated()), id: \.offset) { _, item in
                    Button { selected = item } label: {
                        VStack(alignment: .leading, spacing: 5) {
                            Text(item["period"] as? String ?? "工资单").font(.headline).foregroundStyle(.primary)
                            Text("\(item["currency"] as? String ?? "") · 已发布").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
                if slips.isEmpty { Text("暂无已发布工资单").foregroundStyle(.secondary) }
            }
            .navigationTitle("我的工资单")
            .refreshable { await load() }
            .task { await load() }
            .sheet(item: Binding(get: { selected.map(SlipItem.init) }, set: { selected = $0?.value })) { slip in
                PayslipDetail(item: slip.value)
            }
        }
    }

    private func load() async {
        do { slips = try await API.rows("/api/my/payslips") }
        catch { showError(error.localizedDescription) }
    }
}

private struct SlipItem: Identifiable {
    let value: [String: Any]
    var id: String { value["id"] as? String ?? UUID().uuidString }
    init(_ value: [String: Any]) { self.value = value }
}

private struct PayslipDetail: View {
    let item: [String: Any]
    @State private var detail: [String: Any] = [:]
    @Environment(\.showError) private var showError

    var body: some View {
        NavigationStack {
            List {
                LabeledContent("周期", value: detail["period"] as? String ?? item["period"] as? String ?? "")
                LabeledContent("币种", value: detail["currency"] as? String ?? item["currency"] as? String ?? "")
                ForEach(Array((detail["items"] as? [[String: Any]] ?? []).enumerated()), id: \.offset) { _, row in
                    LabeledContent(row["item_name"] as? String ?? "项目", value: "\(row["amount"] ?? "")")
                }
            }
            .navigationTitle("工资明细")
            .navigationBarTitleDisplayMode(.inline)
            .task { await load() }
        }
    }

    private func load() async {
        guard let id = item["id"] as? String else { return }
        do {
            let data = try await API.request("/api/my/payslips/\(id)")
            detail = try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:]
        } catch { showError(error.localizedDescription) }
    }
}

private struct MessagesView: View {
    @State private var messages: [[String: Any]] = []
    @Environment(\.showError) private var showError

    var body: some View {
        NavigationStack {
            List {
                ForEach(Array(messages.enumerated()), id: \.offset) { _, item in
                    Button { Task { await markRead(item) } } label: {
                        VStack(alignment: .leading, spacing: 5) {
                            HStack {
                                Text(item["title"] as? String ?? "业务通知").font(.headline)
                                Spacer()
                                if (item["read_at"] as? String) == nil { Circle().fill(.orange).frame(width: 7, height: 7) }
                            }
                            Text(item["body"] as? String ?? "").font(.subheadline).foregroundStyle(.secondary)
                        }.padding(.vertical, 4)
                    }.foregroundStyle(.primary)
                }
                if messages.isEmpty { Text("暂时没有消息").foregroundStyle(.secondary) }
            }
            .navigationTitle("消息中心")
            .refreshable { await load() }
            .task { await load() }
        }
    }

    private func load() async {
        do { messages = try await API.rows("/api/messages") }
        catch { showError(error.localizedDescription) }
    }

    private func markRead(_ item: [String: Any]) async {
        guard let id = item["id"] as? String else { return }
        do { _ = try await API.request("/api/messages/\(id)/read", method: "POST"); await load() }
        catch { showError(error.localizedDescription) }
    }
}
