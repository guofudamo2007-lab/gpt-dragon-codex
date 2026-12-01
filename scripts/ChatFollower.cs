using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

// A local reader for ONE identified chat. No Codex client, transport or write handle.
public sealed class DragonChatFollower : IDisposable
{
    public sealed class State {
        public readonly string Model, Effort, Activity, Work, Turn, Notice;
        public readonly bool Available;
        internal State(string model, string effort, string activity, bool available,
                       string work="", string turn="", string notice="") {
            Model=model; Effort=effort; Activity=activity; Available=available;
            Work=work; Turn=turn; Notice=notice;
        }
    }
    readonly string file, threadId, signals;
    readonly Thread worker;
    readonly ManualResetEvent stopped = new ManualResetEvent(false);
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength=2097152 };
    readonly byte[] buffer = new byte[65536];
    readonly MemoryStream line = new MemoryStream();
    volatile State current = new State("", "", "unknown", false);
    string model="", effort="", activity="idle", turn="";
    string work="", notice="", question="";
    string waitingFor="";
    long lastSignal;
    DateTime workUntil;
    DateTime until=DateTime.MinValue, created;
    long offset;
    bool skip;

    public State Snapshot { get { return current; } }
    public DragonChatFollower(string file, string threadId) : this(file,threadId,null) {}
    public DragonChatFollower(string file, string threadId, string signals) {
        this.file=file; this.threadId=Guid.Parse(threadId).ToString();
        this.signals=signals;
        if(!Path.GetFileName(file).EndsWith("-"+this.threadId+".jsonl",StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Chat ID does not match rollout filename");
        worker=new Thread(Loop){IsBackground=true,Name="Dragon current chat"};
        worker.Start();
    }
    static string Get(IDictionary<string,object> map,string key) {
        object value;
        return map!=null && map.TryGetValue(key,out value) ? value as string : null;
    }
    static IDictionary<string,object> Child(IDictionary<string,object> map,string key) {
        object value;
        return map!=null && map.TryGetValue(key,out value) ? value as IDictionary<string,object> : null;
    }
    void Settings(IDictionary<string,object> value,string effortKey) {
        if(value==null)return;
        model=Get(value,"model")??"";
        effort=Get(value,effortKey)??"";
    }
    static string ToolWork(string name) {
        switch(name) {
            case "ImageView": case "view_image": case "read_file": case "Read":
            case "list_dir": case "grep_files": return "reading";
            case "FileChange": case "apply_patch": case "Edit": case "Write": return "writing";
            default: return "";
        }
    }
    void ObserveItem(IDictionary<string,object> item, DateTime stamp) {
        string kind=Get(item,"type");
        string next=ToolWork(kind);
        if(kind=="CommandExecution"){
            object raw;
            item.TryGetValue("command",out raw);
            string command=raw as string ?? "";
            var argv=raw as object[];
            if(argv!=null && argv.Length>0){
                command=argv[0] as string ?? "";
                for(int i=0;i+1<argv.Length;i++){
                    string opt=(argv[i] as string ?? "").ToLowerInvariant();
                    if(opt=="-command" || opt=="-c" || opt=="-lc" || opt=="/c"){
                        command=argv[i+1] as string ?? "";break;
                    }
                }
            }
            // Ignore the contents of multi-line PowerShell string literals.
            command=Regex.Replace(command,"(?ms)@['\"]\\r?\\n.*?^['\"]@", " ");
            if(Regex.IsMatch(command,@"(?i)(?:^|[|;\n]\s*)\s*(?:Set-Content|Add-Content|Out-File)\b"))next="writing";
            else if(Regex.IsMatch(command,@"(?i)(?:^|[|;\n])\s*(?:Get-Content|Get-ChildItem|Select-String|rg|cat|head|tail|ls)\b"))next="reading";
            else {
                object parsed;
                if(item.TryGetValue("parsed_cmd",out parsed) && parsed is System.Collections.IEnumerable)
                    foreach(object op in (System.Collections.IEnumerable)parsed)
                        if(Get(op as IDictionary<string,object>,"type")=="read")next="reading";
            }
        }
        if(kind=="McpToolCall")next=ToolWork(Get(item,"tool"));
        if(next!=""){work=next;workUntil=stamp.AddSeconds(7);}
    }
    void ReadSignals() {
        if(signals==null || activity!="running" || turn=="")return;
        Guid turnGuid;
        if(!Guid.TryParse(turn,out turnGuid))return;
        string prefix=turnGuid.ToString()+"-";
        waitingFor=Directory.GetFiles(signals,prefix+"*.wait").Length>0 ? "permission" : "";
        foreach(string path in Directory.GetFiles(signals,prefix+"*.work")){
            long ticks=File.GetLastWriteTimeUtc(path).Ticks;
            if(ticks<=lastSignal)continue;
            string word=File.ReadAllText(path).Trim();
            if(word!="reading" && word!="writing" && word!="running")continue;
            lastSignal=ticks;
            if(new DateTime(ticks,DateTimeKind.Utc).AddSeconds(8)<DateTime.UtcNow)continue;
            work=word;workUntil=DateTime.UtcNow.AddSeconds(8);
        }
    }
    void Consume() {
        string header=Encoding.UTF8.GetString(line.GetBuffer(),0,(int)Math.Min(400,line.Length));
        // Only deserialize envelope types that can carry a native transition.
        int p=header.IndexOf("\"payload\"",StringComparison.Ordinal);
        if(p>=0){
            string prefix=header.Substring(0,p);
            bool response=prefix.Contains("\"response_item\"");
            if(prefix.Contains("\"type\"") && !prefix.Contains("\"event_msg\"") && !prefix.Contains("\"turn_context\"") && !response)return;
            if(response && (activity!="running" ||
                (!header.Contains("\"request_user_input\"") &&
                 (question=="" || !header.Contains("\"function_call_output\"")))))return;
        }
        string text=Encoding.UTF8.GetString(line.GetBuffer(),0,(int)line.Length);
        var record=json.DeserializeObject(text) as IDictionary<string,object>;
        var payload=Child(record,"payload");
        string type=Get(record,"type");
        if(type=="turn_context"){
            if(turn=="" || turn==Get(payload,"turn_id"))Settings(payload,"effort");
            return;
        }
        if(type=="response_item" && activity=="running"){
            string response=Get(payload,"type"), name=Get(payload,"name"), call=Get(payload,"call_id");
            if(response=="function_call" && name=="request_user_input" && !String.IsNullOrEmpty(call))question=call;
            if(response=="function_call_output" && call==question)question="";
            return;
        }
        if(type!="event_msg")return;
        string id=Get(payload,"turn_id")??"";
        DateTime stamp;
        if(!DateTime.TryParse(Get(record,"timestamp"),null,System.Globalization.DateTimeStyles.RoundtripKind,out stamp))stamp=DateTime.UtcNow;
        stamp=stamp.ToUniversalTime();
        switch(Get(payload,"type")){
            case "thread_settings_applied":
                if(Get(payload,"thread_id")==threadId)Settings(Child(payload,"thread_settings"),"reasoning_effort");
                break;
            case "task_started":
                turn=id; activity="running"; until=DateTime.MinValue; work=notice=question=waitingFor="";lastSignal=0;break;
            case "item_started": case "item_completed":
                if(activity=="running" && turn==id && Get(payload,"thread_id")==threadId)
                    ObserveItem(Child(payload,"item"),stamp);
                break;
            case "task_complete":
            case "turn_aborted":
            case "task_failed":
                if(id!="" && id!=turn)return;
                string kind=Get(payload,"type");
                activity=kind=="task_complete"?"completed":kind=="turn_aborted"?"interrupted":"failed";
                notice=activity=="completed" || activity=="failed" ? activity : "";
                question=waitingFor=work="";until=stamp.AddSeconds(5);
                break;
        }
    }
    void ReadChanges(){
        var info=new FileInfo(file);
        if(!info.Exists)throw new FileNotFoundException();
        if(created!=info.CreationTimeUtc || info.Length<offset){
            created=info.CreationTimeUtc;offset=0;line.SetLength(0);skip=false;
            model=effort=turn="";activity="idle";until=DateTime.MinValue;
            work=notice=question=waitingFor="";lastSignal=0;
        }
        if(info.Length==offset)return;
        using(var stream=new FileStream(file,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)){
            stream.Position=offset;
            int count;
            while(!stopped.WaitOne(0) && (count=stream.Read(buffer,0,buffer.Length))>0){
                for(int start=0;start<count;){
                    int end=Array.IndexOf(buffer,(byte)10,start,count-start);
                    int length=(end<0?count:end)-start;
                    if(line.Length+length>json.MaxJsonLength)skip=true;
                    if(!skip)line.Write(buffer,start,length);
                    if(end<0)break;
                    if(!skip && line.Length>0){
                        try{Consume();}catch(ArgumentException){}catch(InvalidOperationException){}
                    }
                    line.SetLength(0);skip=false;start=end+1;
                }
                offset=stream.Position;
            }
        }
    }
    void Loop(){
        do{
            bool available=true;
            try{ReadChanges();ReadSignals();}catch(IOException){available=false;}catch(UnauthorizedAccessException){available=false;}
            if(until!=DateTime.MinValue && DateTime.UtcNow>=until){activity="idle";until=DateTime.MinValue;}
            bool waiting=activity=="running" && (!String.IsNullOrEmpty(question)||waitingFor!="");
            current=new State(model,effort,available?(waiting?"needs_input":activity):"unknown",available,
                available && activity=="running" && DateTime.UtcNow<workUntil ? work : "",turn,
                available?(waiting?(waitingFor!=""?"permission":"question"):notice):"");
        }while(!stopped.WaitOne(180));
    }
    public void Dispose(){stopped.Set();worker.Join();line.Dispose();stopped.Dispose();}
}
