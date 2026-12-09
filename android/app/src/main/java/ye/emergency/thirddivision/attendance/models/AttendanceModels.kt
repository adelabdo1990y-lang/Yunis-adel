package ye.emergency.thirddivision.attendance.models

enum class UserRole(val key: String) {
    SUPER_ADMIN("super_admin"),
    ADMIN("admin"),
    ATTENDANCE_MANAGER("attendance_manager"),
    SUPERVISOR("supervisor"),
    EMPLOYEE("employee"),
    REPORTS_VIEWER("reports_viewer")
}

enum class AttendanceShift(val key: String) {
    MORNING("morning"),
    EVENING("evening"),
    NIGHT("night")
}

enum class AttendanceStatus(val key: String) {
    PRESENT("present"),
    ABSENT("absent"),
    LATE("late"),
    LEAVE("leave"),
    OFFICIAL_MISSION("official_mission"),
    SUSPENDED("suspended")
}

data class EmployeeRecord(
    val id: String,
    val jobNumber: String,
    val fullName: String,
    val rank: String,
    val departmentId: String,
    val section: String,
    val siteId: String,
    val employmentStatus: String,
    val phone: String = "",
    val email: String = "",
    val hireDate: String = ""
)

data class AttendanceEntry(
    val idempotencyUuid: String,
    val sessionId: String,
    val employeeId: String,
    val jobNumber: String,
    val employeeName: String,
    val departmentId: String,
    val siteId: String,
    val date: String,
    val shift: AttendanceShift,
    val status: AttendanceStatus,
    val notes: String = "",
    val networkPointId: String = "",
    val networkType: String = "offline_cache",
    val recordedBy: String,
    val recordedByName: String,
    val clientRecordedAt: String,
    val syncSource: String = "android",
    val isApproved: Boolean = false
) {
    val deterministicRecordId: String
        get() = "${date}_${shift.key}_${employeeId}"
}
