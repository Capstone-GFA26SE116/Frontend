# Archive Project và Group – hướng dẫn cập nhật Frontend

Backend lưu trữ dự án/nhóm theo hướng giữ dữ liệu, hủy lịch chưa hoàn tất và chuyển đối tượng sang chỉ đọc. FE không cần endpoint mới.

## Trạng thái và API

| Đối tượng | Lưu trữ | Khôi phục | Trạng thái trả về |
|---|---|---|---|
| Project | `POST /api/projects/{projectId}/archive` | `POST /api/projects/{projectId}/restore` | `Status: Archived` / `Active` |
| Group (Leader) | `POST /api/groups/{groupId}/archive` | `POST /api/groups/{groupId}/restore` | `Status: Archived` / `Active` |
| Group (Admin) | `POST /api/admin/groups/{groupId}/archive` | `POST /api/admin/groups/{groupId}/restore` | Admin cần header `X-Admin-Reason` |

Project archive có thể trả `400` nếu tài khoản không sở hữu project. Group archive chỉ Leader được phép; thành viên thường bị từ chối theo quy tắc quyền hiện tại.

## Giao diện khi đã Archived

Hiển thị trạng thái Archived và thông báo:

- Project: “This project is archived and read-only.”
- Group: “This group is archived and read-only.”

Giữ các thao tác xem chi tiết, milestones, tasks/subtasks, tài liệu, bình luận/nhật ký, tiến độ, lịch sử slot và focus history. Ẩn hoặc vô hiệu hóa thao tác tạo/sửa/xóa, đổi status, giao việc, upload/link/sửa/xóa tài liệu, tạo/sửa lịch, Start Focus, mời thành viên, thêm bình luận và gửi/duyệt yêu cầu đổi lịch. Backend vẫn từ chối các lệnh ghi nếu FE gửi trực tiếp.

Khi backend trả lỗi với nội dung “Archived projects are read-only” hoặc “Nhóm đã được lưu trữ, chỉ xem được”, tải lại trạng thái đối tượng và chuyển giao diện sang read-only. Không dựa vào trạng thái cache cũ để cho phép ghi.

## Lịch, dữ liệu và khôi phục

- Sau khi archive thành công, tải lại chi tiết và danh sách project/group, usage dự án (project), calendar tổng hợp, và busy/free hoặc progress nhóm nếu màn hình đang mở.
- Slot chưa hoàn tất bị hủy; slot Done/Skipped và focus history được giữ. Dữ liệu task, milestone, tài liệu, thành viên, assignment, comment và analytics vẫn còn.
- Slot đã đẩy lên Google Calendar được đánh dấu hủy ở local và được dọn trong lần đồng bộ Google tiếp theo. Nếu Google Calendar disconnected hoặc đồng bộ lỗi, archive nội bộ vẫn thành công; FE hiển thị trạng thái sync lỗi/trạng thái đồng bộ hiện có và cho phép người dùng chạy lại sync.
- Tạo hộp thoại xác nhận trước khi archive Project: “Archiving this project will cancel unfinished schedules and release your scheduled time. Existing tasks, documents and work history will be preserved. The project will become read-only. Do you want to continue?”
- Tạo hộp thoại xác nhận trước khi archive Group: “Archiving this group will cancel unfinished group schedules, pending invitations and reschedule requests. All group data and work history will be preserved. The group will become read-only. Do you want to continue?”
- Khôi phục chỉ đổi trạng thái sang Active. Không tự kích hoạt lại slot, invitation, hoặc reschedule request đã bị hủy; người dùng tạo lịch/yêu cầu mới để được kiểm tra xung đột lại. Project restore vẫn chịu hạn mức project đang hoạt động.
- Thành viên vẫn được rời Group đã archive. Khi rời, membership hiện tại bị gỡ nhưng assignments, nhật ký và lịch sử thời gian đã lưu được giữ nguyên.

## Kịch bản kiểm tra FE

1. Archive Project có slot chưa làm và một slot đã Done; xác nhận lịch chưa làm biến khỏi calendar, lịch sử còn đọc được và slot Done còn nguyên.
2. Archive Group; xác nhận từng thành viên nhận thông báo, slot nhóm bị hủy, member busy/free được refresh và group chuyển read-only.
3. Mở lại màn hình Archived bằng URL trực tiếp; dữ liệu lịch sử xem được, mọi nút ghi bị ẩn/vô hiệu hóa.
4. Gửi thử một lệnh ghi trực tiếp tới project/group Archived; FE xử lý lỗi backend và đồng bộ lại trạng thái.
5. Restore Project/Group; xác nhận lịch và yêu cầu đã hủy không tự hoạt động trở lại.
6. Với Google Calendar disconnected hoặc lần sync lỗi, archive vẫn hiện Archived; lần sync sau có thể dọn các event METANOIA đã đánh dấu hủy.

## Subscription Usage – đề xuất theo giao diện mẫu

### Nguồn dữ liệu API

- `GET /api/me/usage` trả về usage và giới hạn của gói đang dùng. `ProjectLimit` và các thông tin gói được đọc từ subscription/plan trong database; FE không hard-code tên gói, giá hay hạn mức.
- `GET /api/subscription-plans` trả danh sách các gói đang hoạt động để render bảng so sánh gói. Chỉ Admin mới nhận được gói không hoạt động.
- API usage giữ lại `ProjectsUsed` để tương thích client cũ. `ProjectsUsed` tiếp tục là số project cá nhân; FE mới dùng các trường bên dưới để hiển thị phần dùng chung.

Ví dụ response `GET /api/me/usage`:

```json
{
  "planName": "Pro",
  "projectLimit": 30,
  "projectsUsed": 12,
  "personalProjectsUsed": 12,
  "ownedGroupsUsed": 6,
  "totalProjectsUsed": 18,
  "remainingProjects": 12,
  "storageLimitMb": 512,
  "storageUsedBytes": 134217728,
  "subscriptionStartAt": "2026-01-01T00:00:00Z",
  "subscriptionEndAt": "2026-01-31T00:00:00Z",
  "remainingDays": 28
}
```

`remainingProjects` là `null` khi `projectLimit` là `null` (không giới hạn); với gói giới hạn, giá trị tối thiểu là 0. Khi không có subscription Active, các trường giới hạn/remaining cũng là `null`, còn usage vẫn được trả về.

### Bố cục gợi ý theo ảnh mẫu

1. Một thẻ **Your subscription** có tên gói hiện tại và badge tên gói. Lấy tên từ `planName`; không suy ra bằng `PlanId` hard-code.
2. Mục **Projects & Groups** hiển thị `totalProjectsUsed / projectLimit`. Thanh tiến độ dùng tổng usage; có thể chia màu theo `personalProjectsUsed` và `ownedGroupsUsed` để giữ cách phân biệt màu trong ảnh mẫu.
3. Bên dưới thanh, hiển thị riêng **Personal Projects**, **Owned Groups**, và **Remaining** từ API. Chú thích rằng group tham gia với vai trò member không bị tính.
4. Các mục **AI Calls** và **Storage** tiếp tục dùng usage/limit hiện có. Giữ chung kiểu thanh tiến độ, khoảng cách, màu sắc, đường phân cách và bo góc của design system sẵn có.
5. Phần so sánh gói lấy danh sách từ `GET /api/subscription-plans`; dùng `Name`, `Price`, `DurationDays`, `AiCallLimit`, `StorageLimitMb`, `ProjectLimit`, `IsActive` trong response để render. Không tạo mảng gói Free/Pro/Premium ở FE.

### Trạng thái nút tạo và đồng bộ usage

- Disable hoặc chặn thao tác **Create Project** và **Create Group** khi `projectLimit != null && totalProjectsUsed >= projectLimit`. Backend vẫn là nơi quyết định cuối cùng; hiển thị nguyên văn `message` từ lỗi API khi request bị từ chối.
- Không áp dụng điều kiện này khi chấp nhận lời mời/tham gia Group với vai trò member.
- Gọi lại `GET /api/me/usage` sau khi tạo, archive hoặc restore Project/Group thành công. Nếu lỗi tạo do đã hết hạn mức, refresh usage để đồng bộ UI.
- Sau khi downgrade, giữ lại các project/group hiện có. Nếu usage vượt giới hạn mới, khóa thao tác tạo mới cho đến khi người dùng archive bớt hoặc nâng gói; không tự archive/xóa dữ liệu.
