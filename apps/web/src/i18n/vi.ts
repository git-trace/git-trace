// Bản tiếng Việt của trang, cùng cấu trúc với en.ts.
import type { Dictionary } from './en'

export const vi: Dictionary = {
  meta: {
    homeTitle: 'Git Trace: Git GUI miễn phí, đồ thị commit cho Orca và VS Code',
    homeDesc:
      'Git GUI miễn phí, mã nguồn mở cho Orca và VS Code: đồ thị commit nhanh, branch, stage và commit, stash, worktree, trình merge ba bên, diff và blame.',
    keywords:
      'git trace, git-trace, git gui, phần mềm git, công cụ git, giao diện git, đồ thị commit, git graph, extension git cho vs code, plugin orca, giải quyết xung đột merge, công cụ merge ba bên, git blame, git worktree, git stash, git client mã nguồn mở',
    docsTitle: 'Cài đặt và dùng Git Trace',
    docsDesc: 'Cài Git Trace vào Orca hoặc VS Code, cùng các lệnh, phím tắt và tùy chọn cài đặt.',
    changelogTitle: 'Nhật ký thay đổi của Git Trace',
    changelogDesc: 'Mỗi bản phát hành của Git Trace có gì mới.',
  },
  nav: {
    home: 'Trang chủ',
    features: 'Tính năng',
    install: 'Cài đặt',
    faq: 'Câu hỏi',
    docs: 'Tài liệu',
    changelog: 'Nhật ký thay đổi',
    sponsor: 'Ủng hộ',
    github: 'GitHub',
    starsLabel: 'GitHub, {count} sao',
    languageLabel: 'Ngôn ngữ',
    otherLanguage: 'English',
    primary: 'Trang',
  },
  hero: {
    lead: 'Panel Git cho Orca và VS Code. *Xem* lịch sử, *commit* ngay từ thanh bên, *theo dõi* mọi worktree và *gỡ* xung đột merge trong ba cột.',
    action: 'Cài Git Trace',
    source: 'Mã nguồn trên GitHub',
    meta: 'Miễn phí, giấy phép MIT · Orca 1.4.291+ · VS Code 1.90+',
  },
  demo: {
    chaptersLabel: 'Các chương của video demo',
    chapters: {
      log: 'Log và graph',
      blame: 'Blame',
      changes: 'Thay đổi và commit',
      worktrees: 'Bảng worktree',
      switcher: 'Chuyển dự án',
      merge: 'Xung đột merge',
    },
    videoLabel:
      'Demo Git Trace: log, blame, commit, bảng worktree, chuyển dự án và một xung đột merge',
  },
  features: {
    title: 'Một panel, ba tab',
    intro:
      'Log, Changes và Worktrees nằm chung một view, ở thanh bên phải của Orca hoặc activity bar của VS Code. Diff, blame và merge mở thành tab editor ngay cạnh code của bạn.',
    docsLink: 'Mọi lệnh và thiết lập',
    items: {
      log: {
        title: 'Log và graph',
        text: 'Làn nhánh, nhãn branch và tag, lọc theo nội dung, branch, tác giả và ngày, cùng chi tiết commit và các branch chứa nó. Log đọc 500 commit mỗi trang khi bạn cuộn.',
        alt: 'Log của Git Trace: graph commit với nhãn branch và tag',
      },
      board: {
        title: 'Bảng worktree',
        text: 'Mỗi worktree là một thẻ: branch, số commit đi trước và đi sau, file chưa commit, và những file sẽ xung đột khi merge vào branch gốc, tìm bằng một lần merge thử không đụng tới file nào.',
        alt: 'Bảng Worktrees: bốn worktree, một cái cảnh báo có thể xung đột với main',
      },
      merge: {
        title: 'Merge ba chiều',
        text: 'Khi merge, rebase, cherry-pick hay revert dừng lại, mở xung đột thành một tab: Yours, Result và Theirs cạnh nhau. Lấy » hoặc « từng thay đổi, sửa kết quả, bấm F7 sang xung đột kế tiếp, rồi Apply.',
        alt: 'Tab merge ba chiều: Yours, Result và Theirs cạnh nhau, một xung đột được đánh dấu',
      },
      changes: {
        title: 'Thay đổi và commit',
        text: 'Stage, unstage và hoàn tác theo từng file, stash, rồi commit, amend, hoặc commit và push. Nút lấp lánh nhờ Claude Code, Codex hoặc Copilot (trong VS Code) viết sẵn commit message.',
        alt: 'Tab Changes: file đã stage, file đã đổi và một stash',
      },
      blame: {
        title: 'Blame và lịch sử file',
        text: 'Ai sửa từng dòng lần cuối, tô màu theo độ cũ, và mọi commit từng chạm vào file, theo được cả khi file đổi tên.',
        alt: 'Tab Blame: mỗi dòng code cạnh commit và tác giả sửa nó lần cuối',
      },
      diff: {
        title: 'Diff trong một tab',
        text: 'Tô màu cú pháp và đánh dấu đúng đoạn đã đổi trong từng dòng. Diff của working tree tự cập nhật khi file thay đổi.',
        alt: 'Tab diff: dòng bị xoá và dòng thêm vào, đánh dấu đoạn thay đổi',
      },
      switcher: {
        title: 'Chuyển dự án',
        text: 'Ctrl/Cmd+K tìm dự án, worktree hoặc branch. Enter hiện Git của nó trong panel, Shift+Enter mở luôn trong Orca, hoặc để panel đi theo workspace Orca đang mở.',
        alt: 'Bộ chuyển dự án: ô tìm kiếm và bốn worktree của git-trace',
      },
    },
  },
  details: {
    title: 'Nhỏ, nhanh và chạy trên máy bạn',
    intro:
      'Git Trace là TypeScript thuần với worker riêng chạy git ngay trên máy của bạn. Orca nạp nguyên trạng; extension VS Code chạy đúng code đó.',
    items: [
      {
        title: 'Không dependency',
        text: 'Không package nào khi chạy: Orca nạp nguyên các file của plugin, còn extension VS Code gói chính các file đó thành một. Panel vẽ bằng DOM thuần.',
      },
      {
        title: 'Lịch sử dài',
        text: 'Log và blame là danh sách ảo, chỉ vẽ những dòng đang hiện, nên hàng chục nghìn commit vẫn cuộn mượt.',
      },
      {
        title: 'Dùng bàn phím',
        text: 'Ctrl/Cmd+K chuyển worktree, F7 sang xung đột kế tiếp, Ctrl/Cmd+Enter để commit hoặc áp dụng kết quả merge.',
      },
      {
        title: 'WSL',
        text: 'Workspace dưới \\\\wsl.localhost chạy git ngay trong distro: không chậm vì đọc file chéo hệ thống, không lỗi "dubious ownership".',
      },
      {
        title: 'Luôn cập nhật',
        text: 'Fetch nền mỗi 15 phút, báo khi upstream có commit mới, và tự làm mới khi file đổi từ bên ngoài editor.',
      },
      {
        title: 'Ở lại trên máy bạn',
        text: 'Ngoài remote của bạn, ảnh tác giả là lời gọi mạng duy nhất tự chạy, và một tùy chọn tắt được nó. Commit message chỉ được gửi tới AI khi bạn bấm nút.',
      },
    ],
  },
  open: {
    title: 'Mã nguồn mở, duy trì nhờ ủng hộ',
    text: 'Git Trace dùng giấy phép MIT và mọi tính năng đều miễn phí: không có gói trả phí. Nếu nó giúp bạn tiết kiệm thời gian, một khoản ủng hộ hằng tháng hoặc một lần trên GitHub Sponsors sẽ giúp dự án được duy trì.',
    sponsor: 'Ủng hộ trên GitHub',
    star: 'Star trên GitHub',
    commitsLabel: 'Các commit mới nhất',
    you: 'Bạn',
    youText: 'Issue hoặc pull request của bạn là phần tiếp theo.',
    youLink: 'Mở một issue',
  },
  install: {
    title: 'Cài vào Orca hoặc VS Code',
    intro: 'Cả hai đều cần git trên PATH; git 2.38 trở lên để báo xung đột chính xác.',
    orca: {
      name: 'Orca',
      needs: '1.4.291 trở lên',
      steps: [
        'Chạy lệnh trong terminal trên máy đang chạy Orca.',
        'Lần chạy đầu dừng với approval_required và liệt kê những quyền plugin cần. Chạy lại lệnh với --approve và fingerprint được in ra.',
        'Mở Git Trace ở thanh bên phải của Orca, hoặc từ bảng lệnh.',
      ],
      fromClone: 'Hoặc từ bản clone, dạng plugin phát triển tự nạp lại khi file thay đổi:',
    },
    vscode: {
      name: 'VS Code',
      needs: '1.90 trở lên',
      steps: [
        'Tìm Git Trace trong khung Extensions rồi cài, hoặc chạy lệnh bên dưới.',
        'Với VSCodium, Cursor và các editor dùng Open VSX, cài từ Open VSX.',
        'Mở Git Trace từ icon của nó trên activity bar. Kéo view sang secondary side bar nếu muốn rộng hơn.',
      ],
      marketplace: 'Visual Studio Marketplace',
      openVsx: 'Open VSX',
    },
    docsLink: 'Hướng dẫn cài đầy đủ',
    copy: 'Sao chép',
    copied: 'Đã chép',
    copyLabel: 'Sao chép lệnh cài đặt',
    copyVscodeLabel: 'Sao chép lệnh cài cho VS Code',
    copyBuildLabel: 'Sao chép các lệnh build và cài đặt',
  },
  faq: {
    title: 'Câu hỏi',
    items: [
      {
        q: 'Git Trace có miễn phí không?',
        a: 'Có. Plugin dùng giấy phép MIT và không giữ lại tính năng nào cho gói trả phí. Việc phát triển được nuôi bằng các khoản ủng hộ qua GitHub Sponsors.',
      },
      {
        q: 'Có dùng được trong VS Code không?',
        a: 'Có. Extension VS Code chạy nguyên code của plugin Orca, nên tính năng và tùy chọn giống hệt; trong VS Code các tùy chọn nằm dưới gitTrace. Cài từ Visual Studio Marketplace, hoặc từ Open VSX trên VSCodium và Cursor; view của nó có icon riêng trên activity bar.',
      },
      {
        q: 'Tôi cần những gì?',
        a: 'Orca 1.4.291 trở lên hoặc VS Code 1.90 trở lên, và git trên PATH của máy chạy editor (trong distro với workspace WSL). git 2.38 trở lên cho dự đoán xung đột chính xác trên bảng Worktrees.',
      },
      {
        q: 'Nó có gửi code của tôi đi đâu không?',
        a: 'Không tự gửi. git chạy trên máy bạn và panel chỉ nói chuyện với worker của plugin. Ngoài fetch và push tới remote của bạn, lời gọi mạng duy nhất tự chạy là lấy ảnh tác giả: email tác giả (mã băm SHA-256 với Gravatar) được gửi tới GitHub, máy chủ GitLab của bạn hoặc Gravatar; tắt authorAvatars để không gửi gì. Code chỉ rời máy khi bạn bấm nút lấp lánh: diff đã stage và 12 subject commit gần nhất được gửi tới AI bạn chọn, dưới tài khoản của chính bạn.',
      },
      {
        q: 'Nó dự đoán xung đột giữa các worktree thế nào?',
        a: 'Với git 2.38 trở lên, bảng thử merge các commit của từng worktree vào nhánh gốc mà không đụng tới file nào. Với git cũ hơn, nó liệt kê các file cả hai bên cùng sửa và ghi chú kết quả là gần đúng.',
      },
      {
        q: 'Có dùng được với WSL không?',
        a: 'Có. Workspace mà Orca mở dưới dạng \\\\wsl.localhost\\<Distro>\\… sẽ chạy git ngay trong distro đó, tránh truy cập file chậm và lỗi "dubious ownership".',
      },
      {
        q: 'Giải quyết xung đột merge thế nào?',
        a: 'Khi một lần merge, rebase, cherry-pick hoặc revert dừng lại, một banner hiện nút Resolve conflicts. Chọn file rồi bấm Merge… để mở tab ba chiều; F7 tới xung đột kế tiếp và Ctrl/Cmd+Enter áp dụng kết quả.',
      },
      {
        q: 'Diff có mở ngay trong panel được không?',
        a: 'Được. Đặt diffOpen thành "Within this panel". Mặc định các diff dùng chung một tab; Ctrl/Cmd+click vào file để mở diff trong tab mới.',
      },
      {
        q: 'Lịch sử dài tới đâu thì vẫn xem được?',
        a: 'Log là danh sách ảo đọc theo trang khi bạn cuộn, mặc định 500 commit một trang (logPageSize, từ 50 tới 5000), nên hàng chục nghìn commit vẫn cuộn mượt mà không phải tải hết.',
      },
    ],
  },
  footer: {
    statement: 'Panel Git miễn phí, mã nguồn mở cho Orca và VS Code.',
    legal: '© 2026 duknd · Giấy phép MIT',
    product: 'Sản phẩm',
    project: 'Dự án',
    docs: 'Tài liệu',
    issues: 'Issue',
    version: 'Phiên bản',
    sourceNote: 'git-trace/git-trace',
  },
  docs: {
    title: 'Cài đặt và dùng Git Trace',
    intro:
      'Cần Orca 1.4.291 trở lên hoặc VS Code 1.90 trở lên, và git trên PATH (trong distro với workspace WSL). git 2.38 trở lên cho dự đoán xung đột chính xác.',
    installOrca: 'Trong Orca',
    installVscode: 'Trong VS Code',
    installVscodeBody:
      'Cài từ Visual Studio Marketplace, từ Open VSX trên VSCodium và Cursor, hoặc bằng lệnh code:',
    installVscodeSource:
      'Hoặc build từ bản clone, cần Node 20.6 trở lên và pnpm 9, rồi cài file .vsix vừa tạo:',
    vscodeOpenNote:
      'Git Trace có icon riêng trên activity bar. Kéo view của nó sang secondary side bar hoặc panel để rộng hơn; diff, blame và merge mở thành tab editor.',
    settingsVscodeNote:
      'Trong VS Code, các tùy chọn này nằm dưới gitTrace. trong Settings, ví dụ gitTrace.pullMode.',
    contents: 'Trên trang này',
    installTitle: 'Cài đặt',
    installCatalog: 'Từ catalog cộng đồng của Orca, hoặc tìm Git Trace trong Settings › Plugins:',
    installLocal:
      'Từ bản clone trên máy, dưới dạng plugin phát triển tự tải lại khi file thay đổi:',
    approvalTitle: 'Lần chạy đầu',
    approvalBody:
      'Git Trace chạy worker riêng (nó khởi động git), nên lần đầu Orca xin phép: lệnh dừng với approval_required, liệt kê quyền của plugin và in ra lệnh để chạy lại với --approve <fingerprint>.',
    openNote:
      'Mở panel Git Trace từ thanh bên phải của Orca, hoặc chạy một lệnh bên dưới từ bảng lệnh.',
    commandsTitle: 'Lệnh',
    commandsNote:
      'Fetch, Update và Push chạy trên repo bạn đang làm việc. Phím Mod+Shift+U là của Orca; extension VS Code không thêm phím tắt nào.',
    keyboardTitle: 'Phím tắt',
    settingsTitle: 'Tùy chọn',
    avatarsNote:
      'Ảnh tác giả do worker tải, không bao giờ do panel. Mỗi lần tra cứu gửi email tác giả (mã băm SHA-256 với Gravatar) tới máy chủ đó; tắt authorAvatars để không gửi gì.',
    aiNote:
      'Commit message chỉ được viết khi bạn bấm nút lấp lánh. Git Trace chạy CLI của chính agent đó (claude -p hoặc codex exec), không công cụ và không hook, hoặc trong VS Code hỏi Copilot trước, rồi gửi diff đã stage (mọi thay đổi đã track nếu chưa stage gì) cùng 12 subject commit gần nhất. Dữ liệu tới AI đó dưới tài khoản của bạn; Git Trace không giữ khóa nào. Đặt commitMessageAi thành off để ẩn nút.',
    colCommand: 'Lệnh',
    colKey: 'Phím',
    colWhere: 'Ở đâu',
    colKeys: 'Phím',
    colAction: 'Tác dụng',
    colSetting: 'Tùy chọn',
    colDefault: 'Mặc định',
    colWhat: 'Tác dụng',
    commands: [
      { name: 'Git Trace: Show Log', key: '' },
      { name: 'Git Trace: Show Changes', key: '' },
      { name: 'Git Trace: Show Worktrees', key: '' },
      { name: 'Git Trace: Switch Project or Worktree', key: '' },
      { name: 'Git Trace: Resolve Conflicts', key: '' },
      { name: 'Git Trace: Fetch', key: 'Bấm vào mục trên thanh trạng thái' },
      { name: 'Git Trace: Update (Pull)', key: 'Mod+Shift+U' },
      { name: 'Git Trace: Push', key: '' },
      { name: 'Git Trace: Checkout to…', key: 'Mod+Shift+B' },
      { name: 'Git Trace: Pull from…', key: '' },
    ],
    keyboard: [
      { where: 'Panel', keys: 'Ctrl/Cmd+K', action: 'Mở bảng chuyển dự án và worktree' },
      {
        where: 'Bảng chuyển',
        keys: 'Enter / Shift+Enter',
        action: 'Hiện Git đó tại đây / mở luôn trong Orca',
      },
      {
        where: 'Bảng chọn branch',
        keys: 'Gõ, ↑ ↓, Enter / Escape',
        action: 'Lọc, di chuyển, chọn / đóng',
      },
      { where: 'Log', keys: '↑ ↓ PageUp PageDown Home End', action: 'Di chuyển lựa chọn' },
      { where: 'Ô lọc log', keys: 'Enter / Escape', action: 'Áp dụng / xóa bộ lọc' },
      { where: 'File thay đổi', keys: 'Ctrl/Cmd+click', action: 'Mở diff trong tab mới' },
      { where: 'Ô commit', keys: 'Ctrl/Cmd+Enter', action: 'Commit' },
      { where: 'Ô commit', keys: 'Ctrl/Cmd+Shift+Enter', action: 'Commit rồi push' },
      { where: 'Trình merge', keys: 'F7 / Shift+F7', action: 'Xung đột kế tiếp / trước đó' },
      {
        where: 'Trình merge',
        keys: 'Ctrl/Cmd+Z (ngoài cột Result)',
        action: 'Hoàn tác quyết định cuối',
      },
      { where: 'Trình merge', keys: 'Ctrl/Cmd+Enter', action: 'Áp dụng kết quả' },
    ],
    settings: [
      { key: 'autoFetchMinutes', def: '15', what: 'Chu kỳ fetch nền; 0 là tắt' },
      {
        key: 'statusRefreshSeconds',
        def: '30',
        what: 'Bao lâu thanh trạng thái đọc lại nhánh; 0 là chỉ khi có thay đổi',
      },
      { key: 'notifyBehind', def: 'true', what: 'Báo khi fetch thấy commit mới trên upstream' },
      { key: 'pullMode', def: 'merge', what: 'ff-only, merge hoặc rebase' },
      { key: 'logPageSize', def: '500', what: 'Số commit đọc mỗi trang log (50 tới 5000)' },
      {
        key: 'diffOpen',
        def: 'tab',
        what: 'Nơi mở diff của file: tab editor hoặc ngay trong panel',
      },
      {
        key: 'authorAvatars',
        def: 'true',
        what: 'Ảnh tác giả từ GitLab, GitHub hoặc Gravatar; tắt thì hiện chữ viết tắt',
      },
      {
        key: 'commitMessageAi',
        def: 'auto',
        what: 'Ai viết commit message: auto, claude, codex hoặc off',
      },
    ],
  },
  changelog: {
    title: 'Nhật ký thay đổi',
    intro: 'Mỗi bản phát hành của Git Trace có gì mới. Lịch sử đầy đủ nằm trong repo.',
    current: 'Bản hiện tại',
    releases: [
      {
        version: '0.1.0',
        notes: [
          'Log commit có đồ thị, nhãn branch và tag, lọc theo nội dung, nhánh, tác giả và ngày, đọc theo trang khi cuộn.',
          'Cây nhánh có thư mục và mục yêu thích: checkout, tạo, đổi tên, xóa, merge, rebase, pull và push.',
          'Thay đổi với stage, unstage và hoàn tác; commit, amend, commit kèm push; stash; banner khi đang merge, rebase, cherry-pick hoặc revert.',
          'Merge, diff và blame mở thành tab, có tô màu cú pháp, blame tô theo tuổi dòng, và lịch sử file theo được cả khi đổi tên.',
          'Bảng Worktrees có dự đoán xung đột, bảng chuyển dự án và worktree, mục trên thanh trạng thái có fetch nền, và hỗ trợ WSL.',
          'Ảnh tác giả từ GitHub, GitLab hoặc Gravatar, bật tắt bằng tùy chọn authorAvatars.',
          'Commit message do Claude Code, Codex hoặc Copilot (trong VS Code) viết, bật tắt bằng tùy chọn commitMessageAi.',
          'Extension VS Code chạy đúng code đó, cùng tính năng và tùy chọn.',
        ],
      },
    ],
  },
  notFound: {
    metaTitle: 'Không tìm thấy trang · Git Trace',
    title: 'Không tìm thấy trang',
    text: 'Không có gì ở địa chỉ này. Trang chủ có video demo và lệnh cài đặt; trang tài liệu có mọi lệnh và tùy chọn.',
    home: 'Về trang chủ',
    docs: 'Hướng dẫn cài đặt',
  },
}
