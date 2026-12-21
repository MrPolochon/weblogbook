using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using System.IO;
using System.Diagnostics;

// Synchronize the Win32 file version of our unsigned build with its managed assembly version.
public static class WindowsVersion {
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr LoadLibraryEx(string name,IntPtr file,uint flags);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool FreeLibrary(IntPtr module);
    delegate bool Language(IntPtr module,IntPtr type,IntPtr name,ushort language,IntPtr param);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool EnumResourceLanguages(IntPtr module,IntPtr type,IntPtr name,Language callback,IntPtr param);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr FindResourceEx(IntPtr module, IntPtr type, IntPtr name,ushort lang);
    [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr LoadResource(IntPtr module,IntPtr entry);
    [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr LockResource(IntPtr data);
    [DllImport("kernel32.dll",SetLastError=true)] static extern int SizeofResource(IntPtr module,IntPtr entry);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern IntPtr BeginUpdateResource(string name,bool clear);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool UpdateResource(IntPtr update,IntPtr type,IntPtr name,ushort language,byte[] data,int size);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool EndUpdateResource(IntPtr update,bool discard);
    static void Check(bool ok){if(!ok) throw new Win32Exception(Marshal.GetLastWin32Error());}
    public static void Set(string file) {
        IntPtr type=(IntPtr)16, name=(IntPtr)1;
        ushort lang=0;
        IntPtr module=LoadLibraryEx(file,IntPtr.Zero,2);
        Check(module!=IntPtr.Zero);
        byte[] data;
        try {
            Check(EnumResourceLanguages(module,type,name,delegate(IntPtr h,IntPtr t,IntPtr n,ushort l,IntPtr p){lang=l;return true;},IntPtr.Zero));
            IntPtr res=FindResourceEx(module,type,name,lang);
            Check(res!=IntPtr.Zero);
            data=new byte[SizeofResource(module,res)];
            IntPtr bytes=LockResource(LoadResource(module,res));
            Check(bytes!=IntPtr.Zero);
            Marshal.Copy(bytes,data,0,data.Length);
        } finally {FreeLibrary(module);}
        int header=6;
        while(BitConverter.ToUInt16(data,header)!=0)header+=2;
        header=(header+5)&~3;
        if(BitConverter.ToUInt32(data,header)!=0xFEEF04BD)throw new InvalidDataException();
        foreach(int offset in new[]{header+8,header+16}){
            if(BitConverter.ToUInt32(data,offset)!=0x10008 && BitConverter.ToUInt32(data,offset)!=0x10009)throw new InvalidDataException("Expected 1.8 or 1.9");
            data[offset]=9; data[offset+4]=2; data[offset+5]=0;
        }
        string text=Encoding.Unicode.GetString(data);
        data=Encoding.Unicode.GetBytes(text.Replace("1.8.0","1.9.2").Replace("1.9.0","1.9.2").Replace("1.9.1","1.9.2"));
        IntPtr handle=BeginUpdateResource(file,false);
        Check(handle!=IntPtr.Zero);
        bool updated=false;
        try { updated=UpdateResource(handle,type,name,lang,data,data.Length); Check(updated); }
        finally {Check(EndUpdateResource(handle,!updated));}
        var v=FileVersionInfo.GetVersionInfo(file);
        if(v.FileVersion!="1.9.2.0"||v.ProductVersion!="1.9.2.0"||v.FileMinorPart!=9)throw new InvalidDataException("Incorrect version");
    }
}

