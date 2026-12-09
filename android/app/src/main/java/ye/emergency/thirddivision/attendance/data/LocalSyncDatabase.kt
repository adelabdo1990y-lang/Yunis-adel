package ye.emergency.thirddivision.attendance.data

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import ye.emergency.thirddivision.attendance.models.AttendanceEntry
import ye.emergency.thirddivision.attendance.models.AttendanceShift
import ye.emergency.thirddivision.attendance.models.AttendanceStatus

class LocalSyncDatabase(context: Context) :
    SQLiteOpenHelper(context, "third_division_attendance.db", null, 1) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS local_sync_queue (
                uuid TEXT PRIMARY KEY,
                record_id TEXT NOT NULL UNIQUE,
                session_id TEXT NOT NULL,
                employee_id TEXT NOT NULL,
                job_number TEXT NOT NULL,
                employee_name TEXT NOT NULL,
                department_id TEXT NOT NULL,
                site_id TEXT NOT NULL,
                attendance_date TEXT NOT NULL,
                shift TEXT NOT NULL,
                status TEXT NOT NULL,
                notes TEXT DEFAULT '',
                network_point_id TEXT DEFAULT '',
                network_type TEXT NOT NULL,
                recorded_by TEXT NOT NULL,
                recorded_by_name TEXT NOT NULL,
                client_recorded_at TEXT NOT NULL,
                sync_state TEXT NOT NULL DEFAULT 'pending'
            )
            """.trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Schema upgrades preserved non-destructively
    }

    fun enqueueAttendance(entry: AttendanceEntry) {
        val values = ContentValues().apply {
            put("uuid", entry.idempotencyUuid)
            put("record_id", entry.deterministicRecordId)
            put("session_id", entry.sessionId)
            put("employee_id", entry.employeeId)
            put("job_number", entry.jobNumber)
            put("employee_name", entry.employeeName)
            put("department_id", entry.departmentId)
            put("site_id", entry.siteId)
            put("attendance_date", entry.date)
            put("shift", entry.shift.key)
            put("status", entry.status.key)
            put("notes", entry.notes)
            put("network_point_id", entry.networkPointId)
            put("network_type", entry.networkType)
            put("recorded_by", entry.recordedBy)
            put("recorded_by_name", entry.recordedByName)
            put("client_recorded_at", entry.clientRecordedAt)
            put("sync_state", "pending")
        }
        writableDatabase.insertWithOnConflict(
            "local_sync_queue",
            null,
            values,
            SQLiteDatabase.CONFLICT_REPLACE
        )
    }

    fun getPendingEntries(): List<AttendanceEntry> {
        val list = mutableListOf<AttendanceEntry>()
        val cursor = readableDatabase.rawQuery(
            "SELECT * FROM local_sync_queue WHERE sync_state IN ('pending', 'failed') ORDER BY client_recorded_at ASC",
            null
        )
        cursor.use {
            while (it.moveToNext()) {
                val shiftVal = AttendanceShift.entries.first { s -> s.key == it.getString(it.getColumnIndexOrThrow("shift")) }
                val statusVal = AttendanceStatus.entries.first { st -> st.key == it.getString(it.getColumnIndexOrThrow("status")) }
                list.add(
                    AttendanceEntry(
                        idempotencyUuid = it.getString(it.getColumnIndexOrThrow("uuid")),
                        sessionId = it.getString(it.getColumnIndexOrThrow("session_id")),
                        employeeId = it.getString(it.getColumnIndexOrThrow("employee_id")),
                        jobNumber = it.getString(it.getColumnIndexOrThrow("job_number")),
                        employeeName = it.getString(it.getColumnIndexOrThrow("employee_name")),
                        departmentId = it.getString(it.getColumnIndexOrThrow("department_id")),
                        siteId = it.getString(it.getColumnIndexOrThrow("site_id")),
                        date = it.getString(it.getColumnIndexOrThrow("attendance_date")),
                        shift = shiftVal,
                        status = statusVal,
                        notes = it.getString(it.getColumnIndexOrThrow("notes")),
                        networkPointId = it.getString(it.getColumnIndexOrThrow("network_point_id")),
                        networkType = it.getString(it.getColumnIndexOrThrow("network_type")),
                        recordedBy = it.getString(it.getColumnIndexOrThrow("recorded_by")),
                        recordedByName = it.getString(it.getColumnIndexOrThrow("recorded_by_name")),
                        clientRecordedAt = it.getString(it.getColumnIndexOrThrow("client_recorded_at")),
                        syncSource = "android",
                        isApproved = false
                    )
                )
            }
        }
        return list
    }

    fun markSynced(uuid: String) {
        val values = ContentValues().apply { put("sync_state", "synced") }
        writableDatabase.update("local_sync_queue", values, "uuid = ?", arrayOf(uuid))
    }
}
